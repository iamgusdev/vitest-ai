import { defineConfig } from 'tsdown'

export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    format: 'esm',
    dts: true,
  },
  {
    entry: { cli: 'src/cli.ts', worker: 'src/vitest/worker.ts' },
    format: 'esm',
    dts: false,
  },
  {
    entry: { 'cases-browser': 'src/cases/web/browser.ts' },
    format: 'esm',
    dts: false,
  },
])
