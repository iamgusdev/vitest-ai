// @env node
import type { McpServer } from '@modelcontextprotocol/server'
import type { CaseRunInput, CaseRunResult } from '../cases/types'
import type { Reports } from '../vitest/reports'
import type { WorkerOutput, Workspace } from '../vitest/types'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { ResourceNotFoundError, ResourceTemplate } from '@modelcontextprotocol/server'
import { failedCaseRun, isRunnable, runCase } from '../cases/execution/batch'
import { caseRunInput, MAX_CASES } from '../cases/schemas'
import { CaseStore, revisionOf } from '../cases/store'
import { errorText } from '../vitest/diagnostics'
import { toolResult } from './tool-result'

const runUri = 'vitest-ai://runs/'
const json = 'application/json'

type CaseRun = { id: string, runId: string, uri: string } & (
  | { status: 'queued' }
  | { status: 'running' }
  | ({ status: 'completed' } & CaseRunResult)
)

interface CaseRunContext {
  workspace: Workspace
  reports: Reports
  signal: AbortSignal
  enqueue: (run: (signal: AbortSignal) => Promise<void>) => Promise<void>
}

export function registerCaseRuns(server: McpServer, { workspace, reports, signal, enqueue }: CaseRunContext): void {
  const store = new CaseStore(workspace.root, workspace.config)
  const runs = new Map<string, CaseRun>()

  async function submit(input: CaseRunInput, requestSignal: AbortSignal): Promise<WorkerOutput> {
    const { manifest } = await store.read()
    const { id } = input
    const row = manifest.cases.find(row => row.id === id)
    if (signal.aborted || requestSignal.aborted) {
      return {
        ok: false,
        error: { status: 'cancelled', message: 'The case submission was cancelled.' },
      }
    }
    if (!row) {
      return {
        ok: false,
        error: { status: 'invalid_input', message: `Unknown case ID: ${id}` },
      }
    }
    if (!isRunnable(row)) {
      return {
        ok: false,
        error: { status: 'invalid_input', message: `Case ${id} needs an expectation and a test binding.` },
      }
    }

    if (runs.size >= MAX_CASES) {
      const oldest = Array.from(runs.values()).find(run => run.status === 'completed')
      if (!oldest) {
        return {
          ok: false,
          error: { status: 'busy', message: 'The case queue is full. Wait for a case to finish and retry.' },
        }
      }
      runs.delete(oldest.uri)
    }

    const runId = randomUUID()
    const uri = `${runUri}${runId}`
    const identity = { id, runId, uri }
    const receipt: CaseRun = { ...identity, status: 'queued' }
    const revision = revisionOf(row)
    runs.set(uri, receipt)
    void enqueue(async (runSignal) => {
      if (runSignal.aborted)
        return
      runs.set(uri, { ...identity, status: 'running' })
      const result = await runCase(workspace, input, reports, runSignal, runId, revision).catch((error: unknown) => failedCaseRun(id, {
        status: 'runner_error',
        message: errorText(error),
      }))
      runs.set(uri, {
        ...identity,
        status: 'completed',
        ...result,
      })
      if (!runSignal.aborted) {
        await server.server.sendResourceUpdated({ uri }).catch((error: unknown) => {
          if (!runSignal.aborted)
            process.stderr.write(`vitest-ai case notification: ${errorText(error)}\n`)
        })
      }
    })
    return { ok: true, result: receipt }
  }

  server.registerResource('vitest-run-result', new ResourceTemplate(`${runUri}{runId}`, { list: undefined }), {
    description: 'The current state or final result of one submitted checklist case.',
    mimeType: json,
  }, (uri) => {
    const run = runs.get(uri.href)
    if (!run)
      throw new ResourceNotFoundError(uri.href)

    return {
      contents: [
        {
          uri: uri.href,
          mimeType: json,
          text: JSON.stringify(run),
        },
      ],
    }
  })

  server.registerTool('vitest_run_case', {
    description: 'Queue one saved checklist case. Read its result URI with resources/read and subscribe with subscriptions/listen to receive a completion update.',
    inputSchema: caseRunInput,
  }, async (input, { mcpReq }) => {
    try {
      return toolResult(await submit(input, mcpReq.signal))
    }
    catch (error) {
      return toolResult({
        ok: false,
        error: {
          status: 'runner_error',
          message: errorText(error),
        },
      })
    }
  })
}
