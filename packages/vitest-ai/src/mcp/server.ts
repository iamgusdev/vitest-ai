import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server'
import type { CaseDetail, Problem, WorkerInput, Workspace } from '../vitest/types'
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { getBatch, runBatch } from '../cases/execution/batch'
import { batchInput } from '../cases/schemas'
import { errorText, withRunRecommendation } from '../vitest/diagnostics'
import { Reports } from '../vitest/reports'
import { runWorker } from '../vitest/runner'
import { contextInput, listInput, runInput } from '../vitest/schemas'
import { registerCaseRuns } from './case-runs'
import { AUTHORING_INSTRUCTIONS, PACKAGE_NAME, TEST_RESULT_META_KEY } from './constants'
import { toolResult } from './tool-result'

type Request = Exclude<WorkerInput, { kind: 'batch' }> extends infer Input
  ? Input extends WorkerInput ? Omit<Input, 'workspace' | 'reportDirectory'> : never
  : never

function problem(error: Problem, kind?: Request['kind']): CallToolResult {
  return toolResult({
    ok: false,
    error: kind === 'run'
      ? withRunRecommendation(error)
      : error,
  })
}

function testProgress(request: ServerContext['mcpReq']): ((test: CaseDetail) => Promise<void>) | undefined {
  const progressToken = request._meta?.progressToken
  if (progressToken === undefined)
    return

  let progress = 0
  return async (test) => {
    if (request.signal.aborted)
      return

    await request.notify({
      method: 'notifications/progress',
      params: {
        progressToken,
        progress: ++progress,
        message: `[${test.state}] ${test.file}: ${test.name}`,
        _meta: { [TEST_RESULT_META_KEY]: test },
      },
    }).catch(() => {})
  }
}

export function createServer(workspace: Workspace, version: string): { server: McpServer, cleanup: () => Promise<void> } {
  const server = new McpServer({ name: PACKAGE_NAME, version }, {
    instructions: AUTHORING_INSTRUCTIONS,
    capabilities: {
      resources: { subscribe: true },
    },
  })
  const reports = new Reports()
  const shutdown = new AbortController()
  let active: Promise<void> | undefined

  function enqueue<T>(operation: (signal: AbortSignal) => Promise<T>, signal = shutdown.signal): Promise<T> {
    const result = (active ?? Promise.resolve()).then(() => operation(signal))
    const tail = result.then(() => {}, () => {})
    active = tail
    void tail.then(() => {
      if (active === tail)
        active = undefined
    })
    return result
  }

  async function run(request: Request, signal: AbortSignal, onTestResult?: (test: CaseDetail) => Promise<void>): Promise<CallToolResult> {
    let directory: string | undefined
    try {
      const artifact = request.kind === 'run' && request.input.report
        ? await reports.allocate(workspace.root)
        : undefined
      if (artifact?.ok)
        directory = artifact.directory

      const started = performance.now()
      const outcome = await runWorker(
        request.kind === 'run'
          ? { ...request, workspace, reportDirectory: directory }
          : { ...request, workspace },
        signal,
        onTestResult,
      )

      if (!outcome.ok)
        return problem(outcome.error, request.kind)

      if (request.kind === 'run')
        outcome.result.durationMs = Math.round(performance.now() - started)

      if (!artifact || signal.aborted)
        return toolResult(outcome)

      if (!artifact.ok) {
        return toolResult({
          ok: true,
          result: { ...outcome.result, reportError: artifact.message },
        })
      }

      try {
        const report = await reports.publish(artifact.directory)
        if (report) {
          directory = undefined
          return toolResult({
            ok: true,
            result: { ...outcome.result, report },
          })
        }

        if (outcome.result.status === 'no_tests')
          return toolResult(outcome)

        return toolResult({
          ok: true,
          result: { ...outcome.result, reportError: 'Vitest did not generate the requested report.' },
        })
      }
      catch (error) {
        return toolResult({
          ok: true,
          result: {
            ...outcome.result,
            reportError: errorText(error),
          },
        })
      }
    }
    catch (error) {
      return problem({
        status: 'runner_error',
        message: errorText(error),
      }, request.kind)
    }
    finally {
      if (directory)
        await reports.discard(directory)
    }
  }

  async function handle(operation: (signal: AbortSignal) => Promise<CallToolResult>, signal: AbortSignal): Promise<CallToolResult> {
    if (active)
      return problem({ status: 'busy', message: 'A Vitest operation is already running in this session. Wait for it to finish and retry.' })

    return enqueue(operation, AbortSignal.any([signal, shutdown.signal])).catch((error: unknown) => problem({
      status: 'runner_error',
      message: errorText(error),
    }))
  }

  server.registerTool('vitest_context', {
    description: 'Find configuration, setup, repository instructions, and nearby Vitest tests before authoring a workspace source file. Read those files and dependencies through your workspace tools.',
    inputSchema: contextInput,
  }, (input, { mcpReq }) => handle(operationSignal => run({ kind: 'context', input }, operationSignal), mcpReq.signal))

  server.registerTool('vitest_list', {
    description: 'Discover test files using local Vitest and the workspace configuration. Returns workspace paths and Vitest project names.',
    inputSchema: listInput,
  }, (input, { mcpReq }) => handle(operationSignal => run({ kind: 'list', input }, operationSignal), mcpReq.signal))

  server.registerTool('vitest_run', {
    description: 'Run local Vitest once using the workspace configuration. Reports individual cases through MCP progress when requested, with logs from failed tests. Returns a final summary, pass rate, elapsed time, and repair recommendations. Includes a native HTML report by default when @vitest/ui is installed. Tests and setup execute as workspace code.',
    inputSchema: runInput,
  }, (input, { mcpReq }) => handle(operationSignal => run({ kind: 'run', input }, operationSignal, testProgress(mcpReq)), mcpReq.signal))

  server.registerTool('vitest_get_batch', {
    description: 'Read the complete saved case checklist, requirements, bindings, and current verification status. Start here to determine which Vitest tests to author or update.',
    inputSchema: z.strictObject({}),
  }, async () => {
    try {
      return toolResult(await getBatch(workspace))
    }
    catch (error) {
      return problem({
        status: 'runner_error',
        message: errorText(error),
      })
    }
  })

  server.registerTool('vitest_run_batch', {
    description: 'Use native Vitest to run selected checklist IDs exactly, or select stale or unverified cases. Returns individual outcomes and the entire current checklist summary.',
    inputSchema: batchInput,
  }, (input, { mcpReq }) => handle(async operationSignal => toolResult(await runBatch(workspace, input, reports, operationSignal)), mcpReq.signal))

  registerCaseRuns(server, {
    workspace,
    reports,
    signal: shutdown.signal,
    enqueue,
  })

  server.registerPrompt('write_vitest_tests', {
    description: 'Author and verify behavior-focused Vitest tests for a workspace source file.',
    argsSchema: z.object({
      source: z.string().min(1).max(1024).describe('Workspace-relative source file path.'),
      goals: z.string().max(2000).optional().describe('Behavior to verify and edge cases to cover.'),
    }),
  }, ({ source, goals }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Write and verify Vitest tests for ${JSON.stringify(source)}.\n${goals
            ? `Behavior to cover: ${goals}\n`
            : ''}\n${AUTHORING_INSTRUCTIONS}`,
        },
      },
    ],
  }))

  return {
    server,
    async cleanup(): Promise<void> {
      shutdown.abort()
      await active
      await reports.close()
    },
  }
}
