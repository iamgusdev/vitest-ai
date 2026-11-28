#!/usr/bin/env node
// @env node
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { version } from '../package.json'
import { listenForCases } from './cases/web/http'
import { createServer } from './mcp/server'
import { errorText } from './vitest/diagnostics'
import { requestedFile } from './workspace'

const usage = 'Usage: vitest-ai --root /absolute/path/to/trusted/workspace [--config relative/vitest.config.ts] [--cases [--port 51271]]'

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      config: { type: 'string' },
      cases: { type: 'boolean' },
      port: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })

  if (values.help || values.version) {
    process.stdout.write(`${values.version ? version : usage}\n`)
    return
  }

  if (!values.root || !isAbsolute(values.root))
    throw new Error(usage)

  const root = await realpath(values.root)
  if (!(await stat(root)).isDirectory())
    throw new Error('--root must be an existing directory.')

  const config = values.config
    ? requestedFile(root, values.config)
    : undefined
  if (values.config && !config)
    throw new Error('--config must refer to an existing file relative to --root.')

  if (values.cases) {
    const port = Number(values.port ?? '51271')
    if (!Number.isInteger(port) || port < 0 || port > 65_535)
      throw new Error('--port must be an integer between 0 and 65535.')

    const page = await listenForCases({ root, config }, port)
    process.stdout.write(`${page.url}\n`)
    process.once('SIGINT', page.close)
    process.once('SIGTERM', page.close)
    return
  }

  const onError = (error: unknown): void => {
    process.stderr.write(`vitest-ai: ${errorText(error)}\n`)
  }
  const entry = serveStdio(() => {
    const { server, cleanup } = createServer({ root, config }, version)
    server.server.onclose = () => {
      void cleanup().catch((error: unknown) => {
        onError(error)
        process.exitCode = 1
      })
    }
    return server
  }, {
    legacy: 'reject',
    transport: new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 1024 * 1024 }),
    onerror: onError,
  })
  const disconnect = (): void => {
    void entry.close().catch(onError)
  }

  process.once('SIGINT', disconnect)
  process.once('SIGTERM', disconnect)
}

try {
  await main()
}
catch (error) {
  process.stderr.write(`vitest-ai: ${errorText(error)}\n`)
  process.exitCode = 1
}
