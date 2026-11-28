import { execFile } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { connect, createFixture, plugin } from './helpers/session'

const exec = promisify(execFile)
const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url))

describe('vitest plugin', () => {
  it('mounts the checklist in Vite through the public dev-server middleware', async () => {
    const fixture = await createFixture()
    try {
      await fixture.write('vite-only.mjs', `import { createServer } from 'vite';
import { vitestAI } from ${JSON.stringify(pathToFileURL(plugin).href)};
delete process.env.VITEST;
const server = await createServer({ configFile: false, plugins: [vitestAI({ cases: true })], server: { host: '127.0.0.1', port: 0 } });
await server.listen();
try {
  const url = new URL('/__vitest-ai__/cases/data', server.resolvedUrls.local[0]);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Checklist response: ' + response.status);
  console.log(JSON.stringify(await response.json()));
}
finally {
  await server.close();
}`)
      const { stdout } = await exec(process.execPath, ['vite-only.mjs'], { cwd: fixture.root })
      expect(JSON.parse(stdout)).toMatchObject({ manifest: 'vitest-ai.cases.yml', cases: [] })
    }
    finally {
      await fixture.cleanup()
    }
  })

  it('uses the MCP report option and preserves configured reporters for direct Vitest runs', async () => {
    const fixture = await createFixture()
    try {
      await fixture.write('plugin.config.mjs', `import { vitestAI } from ${JSON.stringify(pathToFileURL(plugin).href)};
export default {
  plugins: [vitestAI({ htmlReportDirectory: 'report' })],
  test: {
    include: ['other/*.test.mjs'],
    reporters: [['json', { outputFile: 'original.json' }]],
  },
};`)
      const client = await connect(fixture.root, 'plugin.config.mjs')
      try {
        const { data } = await client.call('vitest_run', { report: false })
        expect(data).toMatchObject({
          status: 'passed',
          summary: { passed: 1 },
        })
        expect(data).not.toHaveProperty('report')
        await expect(access(join(fixture.root, 'report'))).rejects.toMatchObject({ code: 'ENOENT' })
      }
      finally {
        await client.close()
      }
      await exec(process.execPath, [
        vitest,
        'run',
        '--config',
        'plugin.config.mjs',
      ], { cwd: fixture.root })
      const json: unknown = JSON.parse(await readFile(join(fixture.root, 'original.json'), 'utf8'))
      expect(json).toMatchObject({ numPassedTests: 1 })
      expect(await readFile(join(fixture.root, 'report/index.html'), 'utf8')).toContain('HTML_REPORT_METADATA')
    }
    finally {
      await fixture.cleanup()
    }
  })
})
