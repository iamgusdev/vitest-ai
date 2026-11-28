import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { previewCases } from '../src/cases/parse'
import { CaseStore, revisionOf } from '../src/cases/store'
import { startCasePage } from './helpers/cases-session'
import { connect, createFixture } from './helpers/session'

describe('case import', () => {
  it('splits numbered and bulleted Chinese and English requirements without guessing expectations', () => {
    expect(previewCases([
      '1. 场景：提交空表单 → 显示必填提示',
      '2、保存草稿',
      '   补充约束：保持当前页面',
      '3) Scenario: add item',
      'Expected: count increases',
      '• 检查返回键 | 保留之前的结果',
    ].join('\n'))).toEqual([
      { scenario: '提交空表单', expected: '显示必填提示' },
      { scenario: '保存草稿\n补充约束：保持当前页面', expected: '' },
      { scenario: 'add item', expected: 'count increases' },
      { scenario: '检查返回键', expected: '保留之前的结果' },
    ])
    expect(previewCases('2.5 元需要复核')[0]).toEqual({ scenario: '2.5 元需要复核', expected: '' })
  })

  it('guards the local write API against stale saves, external origins, invalid paths and oversized input', async () => {
    const fixture = await createFixture()
    const page = await startCasePage(fixture.root)
    try {
      const store = new CaseStore(fixture.root)
      const original = await store.read()
      const endpoint = `${page.url}/data`
      const origin = new URL(page.url).origin
      const post = (body: unknown, sender = origin): Promise<Response> => fetch(endpoint, {
        method: 'POST',
        headers: { 'Origin': sender, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      const write = {
        token: original.token,
        cases: [
          { scenario: 'Submit', expected: 'Saved' },
        ],
      }
      expect((await post(write, 'https://outside.example')).status).toBe(403)
      expect((await post({
        ...write,
        cases: [
          { scenario: 'Outside', expected: '', module: '../outside' },
        ],
      })).status).toBe(400)
      expect((await post({
        text: 'a'.repeat(1024 * 1024 + 1),
      })).status).toBe(413)
      expect((await post(write)).status).toBe(200)
      expect((await post(write)).status).toBe(409)
      const state = await store.read()
      expect(state.manifest.cases).toHaveLength(1)
      expect(state.manifest.cases[0]).toMatchObject({
        scenario: 'Submit',
        expected: 'Saved',
        id: expect.stringMatching(/^CASE-/),
      })
    }
    finally {
      await page.close()
      await fixture.cleanup()
    }
  })

  it('blocks concurrent saves and recovers when the writer is killed', async () => {
    const fixture = await createFixture()
    await fixture.write('pause-save.mjs', `import fs from 'node:fs/promises';
import { basename } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
const write = fs.writeFile;
fs.writeFile = async (file, ...args) => {
  if (typeof file !== 'string' || !basename(file).startsWith('.vitest-ai-cases-')) return write(file, ...args);
  await write(${JSON.stringify(join(fixture.root, 'save-started'))}, '');
  await new Promise(() => {});
};
syncBuiltinESMExports();`)
    const writer = await startCasePage(fixture.root, join(fixture.root, 'pause-save.mjs'))
    const reader = await startCasePage(fixture.root)
    try {
      const store = new CaseStore(fixture.root)
      const { token } = await store.read()
      const save = (url: string, scenario: string): Promise<Response> => fetch(`${url}/data`, {
        method: 'POST',
        headers: { 'Origin': new URL(url).origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          cases: [
            { scenario, expected: 'Saved' },
          ],
        }),
      })
      const interrupted = save(writer.url, 'Interrupted').catch(error => error)
      await vi.waitFor(() => access(join(fixture.root, 'save-started')), { timeout: 5000 })
      expect((await save(reader.url, 'Recovered')).status).toBe(409)

      await writer.close('SIGKILL')
      expect(await interrupted).toBeInstanceOf(Error)
      expect((await save(reader.url, 'Recovered')).status).toBe(200)
      expect((await store.read()).manifest.cases).toMatchObject([
        { scenario: 'Recovered' },
      ])
    }
    finally {
      await writer.close('SIGKILL')
      await reader.close()
      await fixture.cleanup()
    }
  })
})

describe('revision-safe batch executions', () => {
  it('marks changed tests larger than four MiB stale and reruns them', async () => {
    const fixture = await createFixture()
    const client = await connect(fixture.root)
    try {
      const store = new CaseStore(fixture.root)
      const file = 'src/large.unit.test.mjs'
      const { cases: [row] } = await store.save({
        token: (await store.read()).token,
        cases: [
          {
            scenario: 'Checks a fixture',
            expected: 'Equal values',
            binding: { file },
          },
        ],
      })
      if (!row)
        throw new Error('Expected a case to bind.')

      const padding = 'x'.repeat(4 * 1024 * 1024)
      const write = (expected: number): Promise<void> => fixture.write(file, `/*${padding}*/
import { expect, it } from 'vitest';
it('[${row.id}] checks a fixture', () => expect(1).toBe(${expected}));`)
      await write(1)
      expect((await client.call('vitest_run_batch', { report: false })).data).toMatchObject({
        summary: { passed: 1 },
      })

      await write(2)
      expect((await client.call('vitest_get_batch')).data).toMatchObject({
        summary: { stale: 1 },
      })
      expect((await client.call('vitest_run_batch', { mode: 'changed', report: false })).data).toMatchObject({
        selected: [row.id],
        summary: { failed: 1 },
      })
    }
    finally {
      await client.close()
      await fixture.cleanup()
    }
  })

  it('requires an exact project to disambiguate the same marked test in two projects', async () => {
    const fixture = await createFixture()
    const client = await connect(fixture.root)
    try {
      const file = 'src/shared.test.mjs'
      await fixture.write('vitest.config.mjs', `export default { test: { projects: [
        { test: { name: 'left', include: ['src/shared.test.mjs'] } },
        { test: { name: 'right', include: ['src/shared.test.mjs'] } }
      ] }};`)
      const store = new CaseStore(fixture.root)
      const first = await store.save({
        token: (await store.read()).token,
        cases: [
          {
            scenario: 'Same sources',
            expected: 'Passes in right',
            binding: { file },
          },
        ],
      })
      const row = first.cases[0]
      if (!row)
        throw new Error('Expected a case to bind.')
      await fixture.write(file, `import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('[${row.id}] marked test', () => { appendFileSync('ran', 'X'); expect(true).toBe(true); });`)

      const ambiguous = await client.call('vitest_run_batch', { report: false })
      expect(ambiguous.data).toMatchObject({
        summary: { duplicate: 1 },
      })
      await expect(access(join(fixture.root, 'ran'))).rejects.toThrow(/ENOENT/)
      await store.save({
        token: first.token,
        cases: [
          {
            id: row.id,
            scenario: row.scenario,
            expected: row.expected,
            binding: { file, project: 'right' },
          },
        ],
      })
      const result = await client.call('vitest_run_batch', {
        ids: [row.id],
        report: false,
      })
      expect(result.data).toMatchObject({
        selected: [row.id],
        summary: { passed: 1 },
        latestRun: { executedTests: 1 },
      })
      expect(await readFile(join(fixture.root, 'ran'), 'utf8')).toBe('X')
    }
    finally {
      await client.close()
      await fixture.cleanup()
    }
  })

  it('records an in-flight old revision, marks changed source stale, and never revives it after a deletion', async () => {
    const fixture = await createFixture()
    const client = await connect(fixture.root)
    try {
      const store = new CaseStore(fixture.root)
      const { token } = await store.read()
      const file = 'src/revision.unit.test.mjs'
      const first = await store.save({
        token,
        cases: [
          {
            scenario: 'Original',
            expected: 'First',
            binding: { file, project: 'unit' },
          },
        ],
      })
      const row = first.cases[0]
      if (!row)
        throw new Error('Expected one stored case.')

      await fixture.write(file, `import { existsSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('[${row.id}] revision fixture', async () => {
  writeFileSync('in-flight', 'running');
  for (let n = 0; n < 100 && !existsSync('release'); n++) await new Promise(resolve => setTimeout(resolve, 25));
  expect(existsSync('release')).toBe(true);
});`)
      const pending = client.call('vitest_run_batch', { report: false })
      await vi.waitFor(() => access(join(fixture.root, 'in-flight')), { timeout: 5000 })
      const during = await store.save({
        token: first.token,
        cases: [
          {
            id: row.id,
            scenario: row.scenario,
            binding: row.binding,
            expected: 'Second',
          },
        ],
      })
      const revised = during.cases[0]
      expect(revised?.revision).not.toBe(row.revision)
      await fixture.write('release', 'run')
      const previous = await pending
      expect(previous.data).toMatchObject({
        runResults: [
          {
            id: row.id,
            status: 'passed',
            revision: revisionOf(row),
          },
        ],
        cases: [
          { id: row.id, expected: 'Second', status: 'stale' },
        ],
      })

      expect((await client.call('vitest_run_batch', { mode: 'changed', report: false })).data).toMatchObject({
        selected: [row.id],
        cases: [
          { id: row.id, status: 'passed' },
        ],
      })
      const original = await readFile(join(fixture.root, file), 'utf8')
      await fixture.write(file, `${original}\n// existing tests changed`)
      expect((await client.call('vitest_get_batch')).data).toMatchObject({
        cases: [
          { id: row.id, status: 'stale' },
        ],
      })
      const result = await client.call('vitest_run_batch', { timeoutMs: 100, report: false })
      expect(result.data).toMatchObject({
        runResults: [
          { id: row.id, status: 'timeout' },
        ],
        summary: { timeout: 1 },
      })
      await fixture.write(file, 'export {}')
      expect((await client.call('vitest_run_batch', { mode: 'changed', report: false })).data).toMatchObject({
        runResults: [
          { id: row.id, status: 'no_match' },
        ],
      })
      await fixture.write(file, original)
      expect((await store.view()).cases[0]?.status).toBe('stale')
    }
    finally {
      await client.close()
      await fixture.cleanup()
    }
  })
})
