import { access, mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { Client, ProtocolErrorCode } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { connect, createFixture, createStdioTransport } from '../helpers/session'

let fixture: Awaited<ReturnType<typeof createFixture>>
let session: Awaited<ReturnType<typeof connect>>

beforeAll(async () => {
  fixture = await createFixture()
  session = await connect(fixture.root)
})

afterAll(async () => {
  await session?.close()
  await fixture?.cleanup()
})

describe('packaged stdio server against real Vitest', () => {
  it('rejects an initialize-era client and advertises the supported revision', async () => {
    const client = new Client({ name: 'vitest-ai-legacy-test', version: '1.0.0' }, {
      versionNegotiation: { mode: 'legacy' },
    })
    try {
      await expect(client.connect(createStdioTransport(fixture.root))).rejects.toMatchObject({
        code: ProtocolErrorCode.UnsupportedProtocolVersion,
        data: {
          supported: ['2026-07-28'],
        },
      })
    }
    finally {
      await client.close()
    }
  })

  it('discovers the server, lists tools, and serves the test authoring prompt', async () => {
    expect(session.client.getNegotiatedProtocolVersion()).toBe('2026-07-28')
    expect(session.client.getServerVersion()).toMatchObject({ name: 'vitest-ai' })
    expect(session.client.getInstructions()).toContain('observable behavior')
    const tools = await session.client.listTools()
    expect(tools.tools.map(tool => tool.name)).toEqual([
      'vitest_context',
      'vitest_list',
      'vitest_run',
      'vitest_get_batch',
      'vitest_run_batch',
      'vitest_run_case',
    ])
    const run = tools.tools.find(tool => tool.name === 'vitest_run')
    expect(run?.inputSchema.properties?.report).toMatchObject({ type: 'boolean', default: true })
    expect((await session.client.listPrompts()).prompts[0]?.name).toBe('write_vitest_tests')
    const prompt = await session.client.getPrompt({
      name: 'write_vitest_tests',
      arguments: { source: 'src/money.mjs', goals: 'round negative currency' },
    })
    expect(prompt.messages[0]?.content).toMatchObject({
      text: expect.stringContaining('round negative currency'),
    })
  })

  it('provides real setup, instructions, and nearby tests by project', async () => {
    const result = await session.call('vitest_context', { source: 'src/money.mjs', project: 'uni*' })
    expect(result).toMatchObject({
      isError: false,
      data: {
        status: 'context',
        source: 'src/money.mjs',
        config: 'vitest.config.mjs',
        packageFile: 'package.json',
        instructions: ['AGENTS.md', 'src/AGENTS.md'],
        projects: [
          {
            name: 'unit',
            globals: false,
            environment: 'node',
            setupFiles: ['src/setup.mjs'],
          },
        ],
        nearbyTests: [
          { file: 'src/money.unit.test.mjs', project: 'unit' },
          { file: 'src/slow.unit.test.mjs', project: 'unit' },
        ],
      },
    })
  })

  it('discovers configured files and applies exact files, project glob, and limits', async () => {
    expect((await session.call('vitest_list', { limit: 1 })).data).toMatchObject({ status: 'listed', total: 3, truncated: true })
    expect((await session.call('vitest_list', { project: 'integ*' })).data).toMatchObject({
      total: 1,
      files: [
        { file: 'other/money.integration.test.mjs', project: 'integration' },
      ],
    })
    expect((await session.call('vitest_list', {
      files: ['src/money.mjs'],
    })).data).toMatchObject({ status: 'no_tests', total: 0 })
  })

  it('discovers and runs tests from the Vite root using workspace-relative paths', async () => {
    await fixture.write('subdir.config.mjs', `export default { root: './app', test: { include: ['feature.test.mjs'] } };`)
    await fixture.write('app/feature.test.mjs', `import { expect, it } from 'vitest'; it('checks the app', () => expect(1).toBe(2));`)
    await fixture.write('feature.test.mjs', `import { expect, it } from 'vitest'; it('checks the workspace', () => expect(1).toBe(1));`)
    const client = await connect(fixture.root, 'subdir.config.mjs')
    try {
      expect((await client.call('vitest_list')).data).toMatchObject({
        total: 1,
        files: [
          { file: 'app/feature.test.mjs' },
        ],
      })
      expect((await client.call('vitest_run', { report: false })).data).toMatchObject({
        status: 'failed',
        tests: [
          { file: 'app/feature.test.mjs', name: 'checks the app' },
        ],
      })
    }
    finally {
      await client.close()
    }
  })

  it('returns native test results with structured failures and keeps stdout clean', async () => {
    const result = await session.call('vitest_run', {
      files: ['src/money.unit.test.mjs'],
    })
    expect(result).toMatchObject({
      isError: false,
      data: {
        status: 'failed',
        summary: {
          files: 1,
          total: 3,
          executed: 2,
          passed: 1,
          failed: 1,
          skipped: 1,
          pending: 0,
          errors: 0,
          passRatePercent: 50,
        },
        tests: [
          {
            file: 'src/money.unit.test.mjs',
            project: 'unit',
            name: 'money > reports a failed assertion',
            state: 'failed',
            location: {
              line: expect.any(Number),
            },
            logs: [
              {
                type: 'stderr',
                content: expect.stringContaining('fixture failure log'),
              },
            ],
            errors: [
              {
                message: expect.stringContaining('99'),
                assertion: { expected: '99', actual: '100' },
              },
            ],
          },
          { name: 'money > rounds valid currency', state: 'passed' },
          { name: 'money > skips an unavailable currency', state: 'skipped' },
        ],
        recommendations: [
          {
            code: 'assertion_mismatch',
            testIndex: 0,
            action: expect.stringContaining('intended behavior'),
          },
        ],
      },
    })
    expect(result.data.durationMs).toBeGreaterThan(0)
    expect(JSON.stringify(result.data)).not.toContain('fixture test output')
    expect(session.protocolErrors).toEqual([])
    expect((await session.call('vitest_list')).data.status).toBe('listed')
  })

  it('streams case results before the final summary and keeps logs with their failed case', async () => {
    const file = 'src/progress.unit.test.mjs'
    const release = 'release-progress-test'
    await fixture.write(file, `import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';
it('emits failure evidence', () => {
  console.log('old log prefix ' + 'x'.repeat(3000) + 'failure stdout');
  console.error('failure stderr');
  expect(false).toBe(true);
});
it('waits for release', async () => {
  while (!existsSync('${release}')) await delay(15);
  console.log('successful case output');
}, 10000);
it.skip('reports skipped status', () => {});
`)
    const updates: unknown[] = []
    let completed = false
    const run = session.client.callTool({
      name: 'vitest_run',
      arguments: {
        files: [file],
        limit: 1,
        report: false,
      },
    }, {
      onprogress: update => updates.push(update),
      timeout: 15_000,
    }).then((result) => {
      completed = true
      return result
    })
    void run.catch(() => {})
    const resultKey = 'io.github.mdrrrrrr.vitest-ai/test-result'
    const failure = {
      file,
      name: 'emits failure evidence',
      state: 'failed',
      logsTruncated: true,
      logs: [
        {
          type: 'stdout',
          content: expect.stringContaining('failure stdout'),
        },
        {
          type: 'stderr',
          content: expect.stringContaining('failure stderr'),
        },
      ],
    }
    try {
      try {
        await vi.waitFor(() => expect(updates).toContainEqual(expect.objectContaining({
          progress: expect.any(Number),
          _meta: {
            [resultKey]: expect.objectContaining(failure),
          },
        })), { timeout: 5000 })
        expect(completed).toBe(false)
      }
      finally {
        await fixture.write(release, '')
      }
      const result = await run
      expect(result.structuredContent).toMatchObject({
        status: 'failed',
        summary: {
          total: 3,
          passed: 1,
          failed: 1,
          skipped: 1,
          passRatePercent: 50,
        },
        tests: [failure],
        truncated: true,
      })
      expect(updates).toHaveLength(3)
      expect(updates).toEqual(expect.arrayContaining([
        expect.objectContaining({
          _meta: {
            [resultKey]: expect.objectContaining(failure),
          },
        }),
        expect.objectContaining({
          _meta: {
            [resultKey]: expect.objectContaining({ name: 'waits for release', state: 'passed' }),
          },
        }),
        expect.objectContaining({
          _meta: {
            [resultKey]: expect.objectContaining({ name: 'reports skipped status', state: 'skipped' }),
          },
        }),
      ]))
      expect(updates).toMatchObject([
        { progress: 1 },
        { progress: 2 },
        { progress: 3 },
      ])
      expect(JSON.stringify(updates)).not.toContain('successful case output')
      expect(JSON.stringify(updates)).not.toContain('old log prefix')
      expect(session.protocolErrors).toEqual([])
    }
    finally {
      await run.catch(() => {})
      await rm(join(fixture.root, file), { force: true })
      await rm(join(fixture.root, release), { force: true })
    }
  })

  it('suggests different repairs for suite loading errors and test exceptions', async () => {
    const suiteFile = 'src/broken-collection.unit.test.mjs'
    const testFile = 'src/broken-execution.unit.test.mjs'
    await fixture.write(suiteFile, 'throw new Error("fixture collection error");')
    await fixture.write(testFile, 'import { it } from "vitest"; it("throws in the test", () => { throw new TypeError("fixture execution error"); });')
    try {
      const { data } = await session.call('vitest_run', {
        files: [suiteFile, testFile],
        report: false,
      })
      expect(data).toMatchObject({
        status: 'failed',
        errors: [
          { file: suiteFile, message: 'fixture collection error' },
        ],
        tests: [
          {
            file: testFile,
            name: 'throws in the test',
            errors: [
              { name: 'TypeError', message: 'fixture execution error' },
            ],
          },
        ],
        recommendations: [
          {
            code: 'suite_error',
            errorIndex: 0,
            action: expect.stringContaining('setup'),
          },
          {
            code: 'test_error',
            testIndex: 0,
            action: expect.stringContaining('stack trace'),
          },
        ],
      })
    }
    finally {
      await rm(join(fixture.root, suiteFile), { force: true })
      await rm(join(fixture.root, testFile), { force: true })
    }
  })

  it('runs the native full-name filter and distinguishes no match from a pass', async () => {
    const files = ['src/money.unit.test.mjs']
    expect((await session.call('vitest_run', { files, namePattern: '^money > rounds valid currency$', limit: 1 })).data).toMatchObject({
      status: 'passed',
      summary: {
        total: 3,
        executed: 1,
        passed: 1,
        failed: 0,
        skipped: 2,
        passRatePercent: 100,
      },
      truncated: true,
    })
    expect((await session.call('vitest_run', { files, namePattern: '^unmatched$' })).data).toMatchObject({
      status: 'no_tests',
      recommendations: [
        {
          code: 'no_tests',
          action: expect.stringContaining('namePattern'),
        },
      ],
      summary: {
        total: 3,
        executed: 0,
        passed: 0,
        failed: 0,
        skipped: 3,
        passRatePercent: null,
      },
    })
    expect((await session.call('vitest_run', { project: 'integration' })).data).toMatchObject({
      status: 'passed',
      summary: { files: 1, passed: 1 },
    })
  })

  it.each(['skips an unavailable currency', 'supports future currencies'])('returns skipped when the only match is %s', async (name) => {
    const file = 'src/status.unit.test.mjs'
    await fixture.write(file, `import { it } from 'vitest';
it.skip('skips an unavailable currency', () => { throw new Error('should not run'); });
it.todo('supports future currencies');
it('runs when selected', () => {});`)
    try {
      expect((await session.call('vitest_run', {
        files: [file],
        namePattern: `^${name}$`,
        report: false,
      })).data).toMatchObject({
        status: 'skipped',
        recommendations: [
          {
            code: 'skipped',
            action: expect.stringContaining('skip'),
          },
        ],
        summary: {
          executed: 0,
          passed: 0,
          failed: 0,
          passRatePercent: null,
        },
      })
    }
    finally {
      await rm(join(fixture.root, file), { force: true })
    }
  })

  it('skips creating an HTML report when explicitly disabled', async () => {
    const { data } = await session.call('vitest_run', { project: 'integration', report: false })
    expect(data).toMatchObject({
      status: 'passed',
      summary: { passed: 1 },
    })
    expect(data).not.toHaveProperty('report')
    expect(data).not.toHaveProperty('reportError')
    expect(data).not.toHaveProperty('recommendations')
  })

  it('returns test results when the workspace has no Vitest UI', async () => {
    const noUi = await createFixture({ withUi: false })
    const client = await connect(noUi.root)
    try {
      const result = await client.call('vitest_run', { project: 'integration' })
      expect(result).toMatchObject({
        isError: false,
        data: {
          status: 'passed',
          summary: { passed: 1 },
          reportError: expect.stringContaining('@vitest/ui@5.1.2'),
        },
      })
      expect(result.data).not.toHaveProperty('report')
    }
    finally {
      await client.close()
      await noUi.cleanup()
    }
  })

  it('returns safe errors for invalid paths, symlinks and test patterns', async () => {
    await symlink('/etc/hosts', join(fixture.root, 'outside.mjs'))
    for (const source of ['../outside.mjs', '/etc/hosts', 'outside.mjs']) {
      expect(await session.call('vitest_context', { source })).toMatchObject({
        isError: true,
        data: { status: 'invalid_input' },
      })
    }
    expect(await session.call('vitest_run', { namePattern: '[' })).toMatchObject({
      isError: true,
      data: { status: 'invalid_input' },
    })
  })

  it('finds and runs a test added by the host after context lookup', async () => {
    const context = await session.call('vitest_context', { source: 'src/money.mjs' })
    expect(context.data.status).toBe('context')
    const file = 'src/new-currency.unit.test.mjs'
    await fixture.write(file, `import { expect, it } from 'vitest';
import { cents } from './money.mjs';
it('rounds negative values', () => expect(cents(-1.234)).toBe(-123));`)
    expect((await session.call('vitest_list', {
      files: [file],
    })).data).toMatchObject({
      status: 'listed',
      files: [
        { file, project: 'unit' },
      ],
    })
    expect((await session.call('vitest_run', {
      files: [file],
    })).data).toMatchObject({
      status: 'passed',
      summary: { passed: 1 },
    })
  })

  it('reports a missing local Vitest instead of using the server installation', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vitest-ai-no-deps-'))
    const empty = await connect(root)
    try {
      expect(await empty.call('vitest_list')).toMatchObject({
        isError: true,
        data: { status: 'missing_vitest' },
      })
    }
    finally {
      await empty.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('reports config startup failures separately from failing assertions', async () => {
    const broken = await connect(fixture.root, 'broken.config.mjs')
    try {
      expect(await broken.call('vitest_list')).toMatchObject({
        isError: true,
        data: {
          status: 'startup_error',
          message: expect.stringContaining('fixture config could not load'),
        },
      })
      expect(await broken.call('vitest_run', { report: false })).toMatchObject({
        isError: true,
        data: {
          status: 'startup_error',
          recommendations: [
            {
              code: 'startup_error',
              action: expect.stringContaining('configuration'),
            },
          ],
        },
      })
      expect(broken.protocolErrors).toEqual([])
    }
    finally {
      await broken.close()
    }
  })

  it('times out a run and accepts work again', async () => {
    expect(await session.call('vitest_run', {
      files: ['src/slow.unit.test.mjs'],
      timeoutMs: 200,
    })).toMatchObject({
      isError: true,
      data: {
        status: 'timeout',
        recommendations: [
          {
            code: 'timeout',
            action: expect.stringContaining('timeoutMs'),
          },
        ],
      },
    })
    expect((await session.call('vitest_list', { project: 'integration' })).data.status).toBe('listed')
  })

  it('cancels a running process group over MCP and accepts work again', async () => {
    const controller = new AbortController()
    const pending = session.call('vitest_run', {
      files: ['src/slow.unit.test.mjs'],
    }, controller.signal)
    const cancelled = expect(pending).rejects.toThrow('cancelled in test')
    const pidPath = join(fixture.root, 'child.pid')

    try {
      await vi.waitFor(() => access(pidPath), { timeout: 5000 })
      expect(await session.call('vitest_list')).toMatchObject({
        isError: true,
        data: { status: 'busy' },
      })
    }
    finally {
      controller.abort(new Error('cancelled in test'))
    }

    await cancelled
    const childPid = Number(await readFile(pidPath, 'utf8'))
    expect(childPid).toBeGreaterThan(0)
    await vi.waitFor(() => expect(() => process.kill(childPid, 0)).toThrow(/ESRCH/), { timeout: 5000 })
    await vi.waitFor(async () => {
      expect((await session.call('vitest_list', { project: 'integration' })).data.status).toBe('listed')
    }, { timeout: 5000 })
  })
})
