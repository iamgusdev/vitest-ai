import { access } from 'node:fs/promises'
import { get } from 'node:http'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { connect, createFixture } from '../helpers/session'

describe('native Vitest HTML in Chrome', () => {
  it('opens the default report and displays the same failed and passed cases returned over stdio', async () => {
    const fixture = await createFixture()
    const session = await connect(fixture.root)
    try {
      const { data } = await session.call('vitest_run', {
        files: ['src/money.unit.test.mjs'],
      })
      expect(data).toMatchObject({
        status: 'failed',
        summary: { passed: 1, failed: 1, skipped: 1 },
      })
      const report = z.object({
        url: z.url(),
        path: z.string(),
      }).parse(data.report)
      expect(new URL(report.url).hostname).toBe('127.0.0.1')
      expect((await fetch(new URL('/index.html', report.url))).status).toBe(404)
      expect((await fetch(report.url, { method: 'POST' })).status).toBe(405)
      const wrongHost = await new Promise((resolve, reject) => {
        get(report.url, {
          headers: { Host: 'example.test' },
        }, (response) => {
          response.resume()
          resolve(response.statusCode)
        }).once('error', reject)
      })
      expect(wrongHost).toBe(404)

      const browser = await chromium.launch({ executablePath: process.env.VITEST_AI_TEST_CHROME })
      try {
        const page = await browser.newPage()
        const errors: Error[] = []
        page.on('pageerror', error => errors.push(error))
        const response = await page.goto(report.url)
        expect(response?.ok()).toBe(true)
        await page.getByText('reports a failed assertion', { exact: true }).first().waitFor({ state: 'visible' })
        await page.getByText('rounds valid currency', { exact: true }).first().waitFor({ state: 'visible' })
        expect(await page.title()).toMatch(/vitest/i)
        await page.goto(pathToFileURL(report.path).href)
        await page.getByText('reports a failed assertion', { exact: true }).first().waitFor({ state: 'visible' })
        expect(errors).toEqual([])
      }
      finally {
        await browser.close()
      }

      expect(session.protocolErrors).toEqual([])
      await session.close()
      await expect(access(report.path)).rejects.toThrow(/ENOENT/)
      await expect(fetch(report.url)).rejects.toThrow()
    }
    finally {
      await session.close()
      await fixture.cleanup()
    }
  })
})
