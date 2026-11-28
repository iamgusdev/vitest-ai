import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const cli = process.env.VITEST_AI_TEST_CLI ?? fileURLToPath(new URL('../../dist/cli.mjs', import.meta.url))

function waitForUrl(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    const output = child.stdout
    if (!output) {
      reject(new Error('No case server stdout.'))
      return
    }
    const lines = createInterface({ input: output })
    const timer = setTimeout(() => finish(new Error('The case server did not start.')), 5000)
    child.once('error', finish)
    child.once('exit', onExit)
    lines.once('line', onLine)

    function finish(error?: Error, url?: string): void {
      clearTimeout(timer)
      lines.close()
      child.off('error', finish)
      child.off('exit', onExit)
      if (error)
        reject(error)
      else if (url)
        resolve(url)
    }

    function onExit(): void {
      finish(new Error('The case server exited.'))
    }

    function onLine(line: string): void {
      finish(undefined, new URL(line.trim()).href)
    }
  })
}

export async function startCasePage(root: string, preload?: string): Promise<{ url: string, close: (signal?: NodeJS.Signals) => Promise<void> }> {
  const child = spawn(process.execPath, [
    ...(preload
      ? ['--import', preload]
      : []),
    cli,
    '--root',
    root,
    '--cases',
    '--port',
    '0',
  ], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  async function close(signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill(signal)
      await exited
    }
  }

  try {
    return { url: await waitForUrl(child), close }
  }
  catch (error) {
    await close()
    throw error
  }
}
