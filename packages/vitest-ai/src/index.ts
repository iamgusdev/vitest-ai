// @env node
import type { Plugin } from 'vitest/config'
import { realpathSync } from 'node:fs'
import process from 'node:process'
import { caseMiddleware } from './cases/web/http'

export interface VitestAIOptions {
  /** Mount the local case checklist on the Vite dev server. */
  cases?: boolean
  /** Generate a native, self-contained Vitest report in this directory. */
  htmlReportDirectory?: string
}

export function vitestAI(options: VitestAIOptions = {}): Plugin {
  return {
    name: 'vitest-ai',
    enforce: 'post',
    configureServer(server) {
      if (!options.cases || process.env.VITEST === 'true')
        return
      const host = server.config.server.host
      if (host && !['127.0.0.1', 'localhost', '::1'].includes(String(host)))
        throw new Error('The Vitest AI checklist requires a loopback Vite host.')
      server.middlewares.use(caseMiddleware({
        root: realpathSync(server.config.root),
      }))
    },
    config(config, { mode }) {
      if (mode !== 'test' && process.env.VITEST !== 'true')
        return

      const test = config.test ??= {}
      test.includeTaskLocation ??= true

      if (!options.htmlReportDirectory)
        return

      const reporters = Array.isArray(test.reporters)
        ? test.reporters
        : [test.reporters ?? 'default']
      const hasHtml = reporters.some(reporter => (Array.isArray(reporter)
        ? reporter[0]
        : reporter) === 'html')
      if (!hasHtml) {
        test.reporters = [
          ...reporters,
          [
            'html',
            { outputDir: options.htmlReportDirectory, singleFile: true },
          ],
        ]
      }
    },
  }
}
