import type { Writable } from 'node:stream'
// @env node
import type { Vitest } from 'vitest/node'
import type { PreparedRequest, WorkerInput, WorkerOutput } from './types'
import { createWriteStream } from 'node:fs'
import { join, relative } from 'node:path'
import process from 'node:process'
import { text } from 'node:stream/consumers'
import { finished } from 'node:stream/promises'
import { runNativeBatch } from '../cases/execution/native'
import { instructionFiles, requestedFile, workspaceFile } from '../workspace'
import { reportCaseProgress } from './case-progress'
import { MAX_DETAILS } from './constants'
import { errorText, recommendationsForRun, summarizeRun } from './diagnostics'
import { describeProjects, findSpecifications, listMatches, nearbyTests } from './discovery'
import { loadVitest, openVitest, OperationError } from './native'
import { workerInput } from './schemas'

function prepareRequest(request: Exclude<WorkerInput, { kind: 'batch' }>): PreparedRequest {
  const { root } = request.workspace
  if (request.kind === 'context') {
    const source = requestedFile(root, request.input.source)
    if (!source)
      throw new OperationError('invalid_input', 'source must be an existing file inside the configured workspace.')

    return { kind: 'context', source }
  }

  const files = new Set<string>()
  for (const name of request.input.files ?? []) {
    const canonical = requestedFile(root, name)
    if (!canonical)
      throw new OperationError('invalid_input', `Not an existing workspace file: ${name}`)

    files.add(canonical)
  }

  const limit = request.input.limit ?? MAX_DETAILS
  if (request.kind === 'list')
    return { kind: 'list', files, limit }

  try {
    const pattern = request.input.namePattern
      ? new RegExp(request.input.namePattern)
      : undefined
    return { kind: 'run', files, limit, pattern }
  }
  catch (error) {
    throw new OperationError('invalid_input', errorText(error))
  }
}

async function collectResult(vitest: Vitest, root: string, request: PreparedRequest): Promise<WorkerOutput> {
  const selected = request.kind === 'context'
    ? undefined
    : request.files
  const specs = await findSpecifications(vitest, root, selected?.size ? selected : undefined)
  if (request.kind === 'run') {
    if (vitest.config.shard)
      throw new OperationError('runner_error', 'Workspace sharding requires the native Vitest CLI. Open an unsharded config for MCP runs.')

    if (specs.length)
      await vitest.standalone()

    const run = specs.length
      ? await vitest.runTestSpecifications(specs, !request.files.size)
      : { testModules: [], unhandledErrors: [] }
    const result = summarizeRun(root, run, request.limit, vitest.getGlobalTestNamePattern())
    return {
      ok: true,
      result: {
        ...result,
        recommendations: recommendationsForRun(result),
      },
    }
  }

  const selection = listMatches(root, specs)
  if (request.kind === 'list') {
    return {
      ok: true,
      result: {
        status: selection.length ? 'listed' : 'no_tests',
        version: vitest.version,
        total: selection.length,
        files: selection.slice(0, request.limit),
        truncated: selection.length > request.limit,
      },
    }
  }

  const source = relative(root, request.source)
  const configFile = vitest.vite.config.configFile
  const config = configFile && workspaceFile(root, configFile)
  return {
    ok: true,
    result: {
      status: 'context',
      version: vitest.version,
      source,
      config: config
        ? relative(root, config)
        : undefined,
      instructions: instructionFiles(root, request.source),
      packageFile: workspaceFile(root, join(root, 'package.json'))
        ? 'package.json'
        : undefined,
      projects: describeProjects(vitest, root),
      nearbyTests: nearbyTests(source, selection),
    },
  }
}

async function execute(request: WorkerInput, progress?: Writable): Promise<WorkerOutput> {
  const prepared = request.kind === 'batch'
    ? undefined
    : prepareRequest(request)
  const { root } = request.workspace
  let vitest: Vitest
  try {
    const native = await loadVitest(root)
    vitest = await openVitest(
      native,
      request,
      prepared?.kind === 'run'
        ? prepared.pattern
        : undefined,
      progress
        ? reportCaseProgress(root, progress)
        : undefined,
    )
  }
  catch (error) {
    if (error instanceof OperationError)
      throw error

    throw new OperationError('startup_error', errorText(error))
  }

  try {
    if (request.kind === 'batch') {
      if (vitest.config.shard)
        throw new OperationError('runner_error', 'Batch runs require an unsharded Vitest config.')
      return { ok: true, result: await runNativeBatch(vitest, root, request.targets) }
    }
    return await collectResult(vitest, root, prepared ?? prepareRequest(request))
  }
  finally {
    await vitest.close()
  }
}

async function main(): Promise<void> {
  const progress = process.argv.includes('--test-progress')
    ? createWriteStream('', { fd: 4 })
    : undefined
  const progressFinished = progress && finished(progress)
  void progressFinished?.catch(() => {})
  let result: WorkerOutput
  try {
    const input: unknown = JSON.parse(await text(process.stdin))
    result = await execute(workerInput.parse(input), progress)
  }
  catch (error) {
    const status = error instanceof OperationError
      ? error.status
      : 'runner_error'
    result = {
      ok: false,
      error: {
        status,
        message: errorText(error),
      },
    }
  }

  progress?.end()
  await progressFinished
  const response = createWriteStream('', { fd: 3 })
  response.end(JSON.stringify(result))
  await finished(response)
  process.exit(result.ok ? 0 : 1)
}

void main().catch((error: unknown) => {
  process.stderr.write(errorText(error))
  process.exitCode = 1
})
