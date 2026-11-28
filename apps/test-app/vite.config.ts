import vue from '@vitejs/plugin-vue'
import { playwright } from '@vitest/browser-playwright'
import { vitestAI } from 'vitest-ai'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: tag => tag === 'search',
        },
      },
    }),
    vitestAI({ cases: true }),
  ],
  server: { host: '127.0.0.1' },
  test: {
    include: ['test/**/*.browser.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [
        { browser: 'chromium', name: 'chromium' },
      ],
    },
  },
})
