import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { z } from 'zod'

const cli = process.env.VITEST_AI_TEST_CLI ?? fileURLToPath(new URL('../../dist/cli.mjs', import.meta.url))
export const plugin = process.env.VITEST_AI_TEST_PLUGIN ?? fileURLToPath(new URL('../../dist/index.mjs', import.meta.url))
const nodeModules = process.env.VITEST_AI_TEST_MODULES ?? fileURLToPath(new URL('../../node_modules', import.meta.url))
const resultSchema = z.object({
  structuredContent: z.record(z.string(), z.unknown()),
  isError: z.boolean().optional(),
})

const fixtureFiles = {
  'package.json': '{"name":"vitest-ai-fixture","type":"module","private":true}',
  'AGENTS.md': '# Fixture conventions\nUse describe and it.\n',
  'src/AGENTS.md': '# Source conventions\nUse the real currency helpers.\n',
  'vitest.config.mjs': `import { defineConfig } from 'vitest/config';
console.log('fixture config output');
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['src/**/*.unit.test.mjs'], setupFiles: ['src/setup.mjs'] } },
      { test: { name: 'integration', include: ['other/**/*.integration.test.mjs'] } },
    ],
  },
});`,
  'src/money.mjs': 'export const cents = dollars => Math.round(dollars * 100);',
  'src/setup.mjs': 'globalThis.fixtureSetup = "loaded";',
  'src/money.unit.test.mjs': `import { describe, it, expect } from 'vitest';
import { cents } from './money.mjs';
describe('money', () => {
  it('rounds valid currency', () => {
    console.log('fixture test output');
    expect(globalThis.fixtureSetup).toBe('loaded');
    expect(cents(1.234)).toBe(123);
  });
  it('reports a failed assertion', () => {
    console.error('fixture failure log');
    expect(cents(1)).toBe(99);
  });
  it.skip('skips an unavailable currency', () => {});
});`,
  'src/slow.unit.test.mjs': `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';

it('waits for cancellation', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 100)'], { stdio: 'ignore' });
  writeFileSync('child.pid', String(child.pid));
  await new Promise(resolve => setTimeout(resolve, 45000));
}, 50000);`,
  'other/money.integration.test.mjs': `import { it, expect } from 'vitest';
it('loads the integration project', () => expect(true).toBe(true));`,
  'broken.config.mjs': `console.log('loading broken config');
throw new Error('fixture config could not load');`,
}

interface Fixture {
  root: string
  write: (name: string, content: string) => Promise<void>
  cleanup: () => Promise<void>
}

interface Session {
  client: Client
  protocolErrors: Error[]
  call: (name: string, args?: Record<string, unknown>, signal?: AbortSignal) => Promise<{ data: Record<string, unknown>, isError?: boolean }>
  close: () => Promise<void>
}

export async function createFixture({ withUi = true }: { withUi?: boolean } = {}): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'vitest-ai-test-'))
  const fixtureModules = join(root, 'node_modules')
  if (withUi) {
    await symlink(nodeModules, fixtureModules, 'dir')
  }
  else {
    await mkdir(fixtureModules)
    for (const name of ['vitest', 'vite'])
      await symlink(join(nodeModules, name), join(fixtureModules, name), 'dir')
  }
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'other'))
  for (const [path, contents] of Object.entries(fixtureFiles))
    await writeFile(join(root, path), contents)

  return {
    root,
    async write(name: string, content: string): Promise<void> {
      const path = join(root, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, content)
    },
    cleanup: () => rm(root, { force: true, recursive: true }),
  }
}

export function createStdioTransport(root: string, config?: string): StdioClientTransport {
  return new StdioClientTransport({
    command: process.execPath,
    args: [
      cli,
      '--root',
      root,
      ...(config
        ? ['--config', config]
        : []),
    ],
    stderr: 'pipe',
  })
}

export async function connect(root: string, config?: string): Promise<Session> {
  const client = new Client({ name: 'vitest-ai-tests', version: '1.0.0' }, {
    versionNegotiation: {
      mode: { pin: '2026-07-28' },
    },
  })
  const protocolErrors: Error[] = []
  client.onerror = error => protocolErrors.push(error)
  await client.connect(createStdioTransport(root, config))

  return {
    client,
    protocolErrors,
    async call(name: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<{ data: Record<string, unknown>, isError?: boolean }> {
      const raw = await client.callTool({ name, arguments: args }, { signal, timeout: 15_000 })
      const result = resultSchema.parse(raw)
      return { data: result.structuredContent, isError: result.isError }
    },
    close: () => client.close(),
  }
}
