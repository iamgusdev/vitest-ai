// @env node
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = fileURLToPath(new URL('cli.mjs', import.meta.resolve('vitest-ai')))
const client = new Client({ name: 'ticket-workbench', version: '1.0.0' }, {
  versionNegotiation: {
    mode: { pin: '2026-07-28' },
  },
})
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [cli, '--root', root],
  stderr: 'inherit',
})

async function callTool(name, args) {
  const result = await client.callTool({ name, arguments: args }, { timeout: 110_000 })
  if (result.isError || !result.structuredContent)
    throw new Error(`${name} failed: ${JSON.stringify(result.structuredContent ?? result.content)}`)
  return result.structuredContent
}

try {
  await client.connect(transport)
  const { cases } = await callTool('vitest_get_batch')
  const ids = cases.map(({ id }) => id)
  const run = await callTool('vitest_run_batch', { ids, timeoutMs: 90_000, report: true })
  if (run.status !== 'batch')
    throw new Error(`MCP returned ${run.status} instead of a batch run.`)

  for (const outcome of run.runResults) {
    console.log(`${outcome.id}  ${outcome.status}  ${outcome.title ?? ''}`)
    if (outcome.message)
      console.log(outcome.message)
  }

  if (run.report?.path) {
    const destination = join(root, '.vitest-ai/report/index.html')
    await mkdir(dirname(destination), { recursive: true })
    await copyFile(run.report.path, destination)
    console.log(`Native Vitest HTML report: ${destination}`)
  }
  else {
    throw new Error(run.reportError ?? 'MCP did not produce a native Vitest report.')
  }

  const passed = run.runResults.filter(outcome => outcome.status === 'passed').length
  console.log(`Passed ${passed} of ${ids.length} checklist cases over MCP.`)
  if (passed !== ids.length)
    process.exitCode = 1
}
finally {
  await client.close()
}
