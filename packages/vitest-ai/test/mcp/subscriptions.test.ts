import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { CaseStore } from '../../src/cases/store'
import { connect, createFixture } from '../helpers/session'

const receipt = z.object({
  id: z.string(),
  runId: z.uuid(),
  uri: z.string(),
  status: z.literal('queued'),
})

async function readRun(client: Awaited<ReturnType<typeof connect>>['client'], uri: string): Promise<unknown> {
  const { contents } = await client.readResource({ uri })
  const value = z.object({
    uri: z.literal(uri),
    text: z.string(),
  }).parse(contents[0])
  return JSON.parse(value.text)
}

function gatedTest(id: string, name: string, expected: boolean): string {
  return `import { existsSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('[${id}] ${name}', async () => {
  writeFileSync('${name}-started', '');
  while (!existsSync('${name}-release')) await new Promise(resolve => setTimeout(resolve, 20));
  expect(true).toBe(${expected});
}, 10000);`
}

describe('per-case MCP subscriptions over stdio', () => {
  it('accepts the second case while the first runs and delivers each outcome separately', async () => {
    const fixture = await createFixture()
    const session = await connect(fixture.root)
    try {
      const { client } = session
      expect(client.getServerCapabilities()).toMatchObject({
        resources: { subscribe: true },
      })
      expect((await client.listTools()).tools.map(tool => tool.name)).toContain('vitest_run_case')

      const store = new CaseStore(fixture.root)
      const firstFile = 'src/first-subscription.unit.test.mjs'
      const secondFile = 'src/second-subscription.unit.test.mjs'
      const manifest = await store.save({
        token: (await store.read()).token,
        cases: [
          {
            scenario: 'First',
            expected: 'Passes',
            binding: { file: firstFile },
          },
          { scenario: 'Second', expected: 'Passes' },
        ],
      })
      const [first, second] = manifest.cases
      if (!first || !second)
        throw new Error('Expected two saved cases.')

      const notifications: string[] = []
      client.setNotificationHandler('notifications/resources/updated', ({ params }) => {
        notifications.push(params.uri)
      })
      await fixture.write(firstFile, gatedTest(first.id, 'first', true))
      const firstRun = receipt.parse((await session.call('vitest_run_case', { id: first.id, report: false })).data)
      expect(firstRun.uri).toBe(`vitest-ai://runs/${firstRun.runId}`)
      const firstSubscription = await client.listen({
        resourceSubscriptions: [firstRun.uri],
      })
      expect(firstSubscription.honoredFilter.resourceSubscriptions).toEqual([firstRun.uri])
      await vi.waitFor(() => access(join(fixture.root, 'first-started')), { timeout: 5000 })
      expect(await readRun(client, firstRun.uri)).toMatchObject({ id: first.id, status: 'running' })

      await expect(session.call('vitest_run_case', { id: second.id })).resolves.toMatchObject({
        isError: true,
        data: { status: 'invalid_input' },
      })
      await fixture.write(secondFile, gatedTest(second.id, 'second', false))
      await store.save({
        token: manifest.token,
        cases: [
          {
            id: second.id,
            scenario: second.scenario,
            expected: second.expected,
            binding: { file: secondFile },
          },
        ],
      })
      const secondRun = receipt.parse((await session.call('vitest_run_case', { id: second.id })).data)
      const secondSubscription = await client.listen({
        resourceSubscriptions: [secondRun.uri],
      })
      expect(await readRun(client, secondRun.uri)).toMatchObject({ id: second.id, status: 'queued' })

      await fixture.write('first-release', '')
      await vi.waitFor(() => expect(notifications).toEqual([firstRun.uri]), { timeout: 5000 })
      expect(await readRun(client, firstRun.uri)).toMatchObject({
        id: first.id,
        runId: firstRun.runId,
        status: 'completed',
        outcome: { id: first.id, status: 'passed' },
      })
      await vi.waitFor(() => access(join(fixture.root, 'second-started')), { timeout: 5000 })
      expect(await readRun(client, secondRun.uri)).toMatchObject({ id: second.id, status: 'running' })

      await fixture.write('second-release', '')
      await vi.waitFor(() => expect(notifications).toEqual([firstRun.uri, secondRun.uri]), { timeout: 5000 })
      const completed = await readRun(client, secondRun.uri)
      expect(completed).toMatchObject({
        id: second.id,
        runId: secondRun.runId,
        status: 'completed',
        outcome: {
          id: second.id,
          status: 'failed',
          assertion: { expected: 'false', actual: 'true' },
        },
      })
      const { report: { url } } = z.object({
        report: z.object({
          url: z.url(),
        }),
      }).parse(completed)
      expect((await fetch(url)).ok).toBe(true)
      expect((await store.view()).summary).toEqual({ passed: 1, failed: 1 })

      await firstSubscription.close()
      await secondSubscription.close()
      expect(session.protocolErrors).toEqual([])
    }
    finally {
      await session.close()
      await fixture.cleanup()
    }
  })

  it('keeps a completed result readable for late subscribers and rejects a superseded queued revision', async () => {
    const fixture = await createFixture()
    const session = await connect(fixture.root)
    try {
      const { client } = session
      const store = new CaseStore(fixture.root)
      const file = 'src/revision-subscription.unit.test.mjs'
      const manifest = await store.save({
        token: (await store.read()).token,
        cases: [
          {
            scenario: 'Checks the original requirement',
            expected: 'Passes',
            binding: { file },
          },
        ],
      })
      const [row] = manifest.cases
      if (!row)
        throw new Error('Expected a saved case.')

      await fixture.write(file, gatedTest(row.id, 'original', true))
      const args = { id: row.id, report: false }
      const original = receipt.parse((await session.call('vitest_run_case', args)).data)
      await vi.waitFor(() => access(join(fixture.root, 'original-started')), { timeout: 5000 })
      const queued = receipt.parse((await session.call('vitest_run_case', args)).data)
      await store.save({
        token: manifest.token,
        cases: [
          {
            id: row.id,
            scenario: row.scenario,
            expected: 'New requirement',
            binding: { file },
          },
        ],
      })
      await fixture.write('original-release', '')
      await vi.waitFor(async () => {
        expect(await readRun(client, queued.uri)).toMatchObject({
          status: 'completed',
          outcome: { id: row.id, status: 'error' },
          operationError: { status: 'invalid_input' },
        })
      }, { timeout: 5000 })

      const subscription = await client.listen({
        resourceSubscriptions: [original.uri],
      })
      expect(subscription.honoredFilter.resourceSubscriptions).toEqual([original.uri])
      expect(await readRun(client, original.uri)).toMatchObject({
        status: 'completed',
        outcome: { id: row.id, status: 'passed' },
      })
      expect((await store.view()).summary).toEqual({ stale: 1 })
      await subscription.close()
    }
    finally {
      await session.close()
      await fixture.cleanup()
    }
  })
})
