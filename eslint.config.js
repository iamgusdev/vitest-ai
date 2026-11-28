import antfu from '@antfu/eslint-config'

export default antfu({
  type: 'lib',
  pnpm: true,
  antislop: true,
  vue: true,
  formatters: { css: true, html: true },
  ignores: ['.agents/skills/**'],
})
