import type { CaseDetail, WorkerInput, WorkerOutput } from './types'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { DEFAULT_TIMEOUT_MS } from './constants'
import { errorText } from './diagnostics'
import { caseDetail, workerOutput } from './schemas'

const workerPath = fileURLToPath(new URL('./worker.mjs', import.meta.url))
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024
const MAX_LOG_BYTES = 8000

export async function runWorker(request: WorkerInput, signal: AbortSignal, onTestResult?: (test: CaseDetail) => Promise<void>): Promise<WorkerOutput> {
  if (signal.aborted) {
    return {
      ok: false,
      error: { status: 'cancelled', message: 'The MCP client cancelled this operation.' },
    }
  }

  const child = spawn(process.execPath, onTestResult
    ? [workerPath, '--test-progress']
    : [workerPath], {
    cwd: request.workspace.root,
    detached: true,
    stdio: [
      'pipe',
      'pipe',
      'pipe',
      'pipe',
      onTestResult ? 'pipe' : 'ignore',
    ],
  })

  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let logs = Buffer.alloc(0)
    let interrupted: WorkerOutput | undefined
    let spawnError: Error | undefined
    const progress = child.stdio[4]
    const progressSent = onTestResult && progress instanceof Readable
      ? forwardTestResults(progress, onTestResult).catch((error: unknown) => {
          progress.resume()
          stop({
            ok: false,
            error: {
              status: 'runner_error',
              message: errorText(error),
            },
          })
        })
      : undefined

    const readLog = (chunk: Buffer): void => {
      logs = Buffer.concat([logs, chunk]).subarray(-MAX_LOG_BYTES)
    }
    child.stdout?.on('data', readLog)
    child.stderr?.on('data', readLog)
    const response = child.stdio[3]
    if (!(response instanceof Readable)) {
      killGroup()
      resolve({
        ok: false,
        error: { status: 'runner_error', message: 'Could not open the Vitest result pipe.' },
      })
      return
    }

    function stop(result: WorkerOutput): void {
      if (interrupted)
        return

      interrupted = result
      killGroup()
    }

    function killGroup(): void {
      if (!child.pid)
        return

      try {
        process.kill(-child.pid, 'SIGKILL')
      }
      catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH'))
          spawnError = new Error(errorText(error))
      }
    }

    const timeoutMs = request.input.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const deadline = setTimeout(() => {
      stop({
        ok: false,
        error: { status: 'timeout', message: `Vitest exceeded the ${timeoutMs} ms operation timeout.` },
      })
    }, timeoutMs)
    const cancel = (): void => {
      stop({
        ok: false,
        error: { status: 'cancelled', message: 'The MCP client cancelled this operation.' },
      })
    }

    response.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > MAX_RESPONSE_BYTES) {
        stop({
          ok: false,
          error: { status: 'runner_error', message: 'Vitest returned too much detail. Retry with a smaller limit or file selection.' },
        })
        return
      }

      chunks.push(chunk)
    })
    response.on('error', (error) => {
      spawnError ??= error
    })
    child.on('error', (error) => {
      spawnError ??= error
    })
    child.stdin?.on('error', (error) => {
      spawnError ??= error
    })
    child.once('exit', killGroup)
    child.once('close', async (code, exitSignal) => {
      if (!interrupted)
        await progressSent
      clearTimeout(deadline)
      signal.removeEventListener('abort', cancel)

      if (interrupted) {
        resolve(interrupted)
        return
      }

      const details = logs.toString('utf8').trim() || undefined
      try {
        const result = workerOutput.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        if (result.ok && code === 0) {
          resolve(result)
          return
        }
        if (!result.ok) {
          resolve({
            ok: false,
            error: { ...result.error, details },
          })
          return
        }
      }
      catch {}

      const message = spawnError?.message ?? `Vitest exited before returning results (${exitSignal || code || 'unknown'}).`
      resolve({
        ok: false,
        error: { status: 'runner_error', message, details },
      })
    })

    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted)
      cancel()

    child.stdin?.end(JSON.stringify(request))
  })
}

async function forwardTestResults(input: Readable, send: (test: CaseDetail) => Promise<void>): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Infinity })
  try {
    for await (const line of lines)
      await send(caseDetail.parse(JSON.parse(line)))
  }
  finally {
    lines.close()
  }
}
