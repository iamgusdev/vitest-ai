import type { Locator, Page } from 'playwright'
import type { CaseRow } from '../../src/cases/types'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'
import { CaseStore } from '../../src/cases/store'
import { startCasePage } from '../helpers/cases-session'
import { connect, createFixture } from '../helpers/session'

function row(page: Page, id: string): Locator {
  return page.locator(`[data-case-id="${id}"]`)
}

async function updateExpectation(page: Page, item: CaseRow, value: string): Promise<void> {
  await row(page, item.id).getByRole('button', { name: `编辑 ${item.id}` }).click()
  await page.getByLabel('预期', { exact: true }).fill(value)
  await page.getByRole('button', { name: '保存用例' }).click()
  await row(page, item.id).getByText(value, { exact: true }).waitFor()
}

describe('case checklist in Chrome with installed stdio server', () => {
  it('imports twenty requirements, links failures, then reruns exactly the two edited rows', async () => {
    const fixture = await createFixture()
    const web = await startCasePage(fixture.root)
    const client = await connect(fixture.root)
    const browser = await chromium.launch({ executablePath: process.env.VITEST_AI_TEST_CHROME })
    try {
      const page = await browser.newPage({
        permissions: ['clipboard-read', 'clipboard-write'],
      })
      page.setDefaultTimeout(6000)
      await page.goto(web.url)
      await page.getByText('还没有用例', { exact: true }).waitFor()
      expect(await page.getByRole('button', { name: '复制 IDE 指令' }).isVisible()).toBe(false)
      const importButton = page.getByRole('button', { name: '导入需求' })
      await importButton.click()
      await page.getByRole('dialog', { name: '导入需求' }).waitFor()
      expect(await page.locator(':focus').getAttribute('id')).toBe('intake')
      await page.keyboard.press('Escape')
      expect(await page.locator(':focus').getAttribute('id')).toBe('import-button')
      await importButton.click()
      await page.locator('#intake').fill(Array.from({ length: 20 }, (_, index) => index === 5
        ? `${index + 1}. 需求 ${index + 1} 待确认`
        : `${index + 1}. 场景：需求 ${index + 1} → 预期 ${index + 1}`).join('\n'))
      await page.getByRole('button', { name: '预览拆分' }).click()
      await page.getByRole('dialog', { name: '预览 20 条需求' }).waitFor()
      await page.getByRole('button', { name: '返回编辑' }).click()
      expect(await page.locator('#intake').inputValue()).toContain('需求 20')
      await page.getByRole('button', { name: '预览拆分' }).click()
      expect(await page.getByRole('textbox', { name: '预期 6', exact: true }).inputValue()).toBe('')
      await page.getByRole('textbox', { name: '预期 20', exact: true }).fill('预览时补充的预期')
      await page.getByRole('button', { name: '确认写入清单' }).click()
      await page.getByText('已写入 20 条需求。').waitFor()
      await page.getByRole('button', { name: '复制 IDE 指令' }).click()
      await page.getByText('已复制。请粘贴到 IDE 对话中。').waitFor()
      expect(await page.getByRole('textbox', { name: 'IDE 指令' }).isVisible()).toBe(false)
      const instructions = await page.evaluate(() => navigator.clipboard.readText())
      expect(instructions).toContain('vitest_run_case({ id })')
      expect(instructions).toContain('vitest_run_batch({ ids: [id] })')

      const store = new CaseStore(fixture.root)
      const state = await store.view()
      const [a, b, noMatch, duplicate, skipped, clarification] = state.cases
      if (!a || !b || !noMatch || !duplicate || !skipped || !clarification)
        throw new Error('The browser import did not produce the expected rows.')

      const firstFile = 'src/first.unit.test.mjs'
      const secondFile = 'src/second.unit.test.mjs'
      const otherFile = 'src/other.unit.test.mjs'
      await fixture.write(firstFile, `import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('[${a.id}] first assertion', () => { appendFileSync('ran', 'A'); expect(1).toBe(1); });
it('[CASE-UNSELECTED] must remain skipped', () => { appendFileSync('ran', 'X'); throw new Error('unselected'); });`)
      await fixture.write(secondFile, secondTest(b.id, 2))
      await fixture.write(otherFile, `import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
it('[${duplicate.id}] duplicate one', () => appendFileSync('ran', 'D'));
it('[${duplicate.id}] duplicate two', () => appendFileSync('ran', 'D'));
it.skip('[${skipped.id}] intentionally skipped', () => appendFileSync('ran', 'S'));`)
      await store.save({
        token: state.token,
        cases: [
          [a, firstFile],
          [b, secondFile],
          [noMatch, otherFile],
          [duplicate, otherFile],
          [skipped, otherFile],
        ].map(([item, file]) => {
          if (typeof item !== 'object' || typeof file !== 'string')
            throw new TypeError('Missing test binding.')
          return {
            id: item.id,
            scenario: item.scenario,
            expected: item.expected,
            binding: { file, project: 'unit' },
          }
        }),
      })
      expect((await client.call('vitest_get_batch')).data).toMatchObject({
        cases: expect.any(Array),
        summary: { pending: 5, needs_clarification: 1, unbound: 14 },
        instructions: expect.stringContaining('[CASE-ID]'),
      })
      const first = await client.call('vitest_run_batch')
      expect(first.data).toMatchObject({
        summary: {
          passed: 1,
          failed: 1,
          no_match: 1,
          duplicate: 1,
          skipped: 1,
          needs_clarification: 1,
          unbound: 14,
        },
        report: {
          url: expect.stringContaining('127.0.0.1'),
        },
        assessment: {
          state: 'action_required',
          priority: {
            decision: 'needs_confirmation',
            caseIds: [clarification.id],
          },
        },
        cases: expect.arrayContaining([
          expect.objectContaining({
            id: clarification.id,
            recommendation: expect.objectContaining({ code: 'missing_expectation', decision: 'needs_confirmation' }),
          }),
          expect.objectContaining({
            id: b.id,
            recommendation: expect.objectContaining({
              code: 'assertion_mismatch',
              decision: 'investigate',
              evidence: expect.objectContaining({
                caseId: b.id,
                file: secondFile,
                assertion: { expected: '2', actual: '1' },
                location: expect.objectContaining({ line: 3 }),
                runId: expect.any(String),
              }),
            }),
          }),
          expect.objectContaining({
            scenario: '需求 7',
            recommendation: expect.objectContaining({ code: 'missing_binding', decision: 'test_only' }),
          }),
        ]),
      })
      expect((await readFile(join(fixture.root, 'ran'), 'utf8')).split('').sort().join('')).toBe('AB')
      await page.getByRole('button', { name: '刷新' }).click()
      await row(page, a.id).getByText('通过', { exact: true }).waitFor()
      await row(page, b.id).getByText('失败', { exact: true }).waitFor()
      expect(await row(page, b.id).textContent()).toContain('需求 2')
      expect(await row(page, b.id).textContent()).toContain('expected')
      await row(page, clarification.id).getByText('待澄清', { exact: true }).waitFor()
      await page.getByText('最近一次 Vitest 运行：实际执行 2 条测试').waitFor()
      for (const label of [
        '全部用例 20 条',
        '通过 1',
        '失败 1',
        '待澄清 1',
        '未绑定 14',
        '跳过 1',
        '无匹配 1',
        '重复匹配 1',
      ])
        await page.getByRole('button', { name: label, exact: true }).waitFor()
      expect(await page.getByRole('button', { name: '待重跑 0', exact: true }).isVisible()).toBe(false)
      await page.getByRole('button', { name: '查看优先条目 (1)', exact: true }).click()
      expect(await page.locator('#cases tr').count()).toBe(1)
      await row(page, clarification.id).locator('[data-reason="missing_expectation"]').getByText('先向用户确认应观察到的结果，再编写或修改测试。').waitFor()
      await row(page, clarification.id).getByRole('button', { name: `补充预期 ${clarification.id}` }).click()
      expect(await page.locator(':focus').getAttribute('id')).toBe('edit-expected')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '失败 1', exact: true }).click()
      expect(await page.locator('#cases tr').count()).toBe(1)
      await row(page, b.id).getByText('需求 2', { exact: true }).waitFor()
      await row(page, b.id).getByText('失败详情', { exact: true }).click()
      await row(page, b.id).getByText('断言预期 2 · 实际 1', { exact: true }).waitFor()
      await page.getByRole('button', { name: '未绑定 14', exact: true }).click()
      expect(await page.locator('#cases tr').count()).toBe(14)
      expect(await page.locator('#cases tr [data-reason="missing_binding"]').count()).toBe(14)
      await page.getByRole('button', { name: /^关联测试 CASE-/ }).first().click()
      expect(await page.locator(':focus').getAttribute('id')).toBe('edit-file')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '全部用例 20 条', exact: true }).click()

      const report = await row(page, b.id).getByRole('link', { name: 'Vitest 报告' }).getAttribute('href')
      if (!report)
        throw new Error('The failed case has no report.')
      const detail = await browser.newPage()
      detail.setDefaultTimeout(6000)
      await detail.goto(new URL(report, web.url).href)
      await detail.getByText(`[${b.id}] second assertion`, { exact: true }).first().waitFor()
      expect(await detail.title()).toMatch(/vitest/i)
      const source = await row(page, b.id).getByRole('link', { name: secondFile }).getAttribute('href')
      if (!source)
        throw new Error('The failed case has no source link.')
      expect(await (await page.request.get(new URL(source, web.url).href)).text()).toContain('toBe(2)')

      await updateExpectation(page, a, '更新后的预期一')
      await updateExpectation(page, b, '更新后的预期二')
      await row(page, a.id).getByText('待重跑', { exact: true }).waitFor()
      await row(page, b.id).getByText('待重跑', { exact: true }).waitFor()
      await fixture.write(secondFile, secondTest(b.id, 1))
      const rerun = await client.call('vitest_run_batch', { mode: 'changed' })
      expect(rerun.data).toMatchObject({
        selected: [a.id, b.id],
        summary: {
          passed: 2,
          no_match: 1,
          duplicate: 1,
          skipped: 1,
          needs_clarification: 1,
          unbound: 14,
        },
      })
      expect((await readFile(join(fixture.root, 'ran'), 'utf8')).split('').sort().join('')).toBe('AABB')
      await page.getByRole('button', { name: '刷新' }).click()
      await row(page, b.id).getByText('通过', { exact: true }).waitFor()
      await row(page, duplicate.id).getByText('重复匹配', { exact: true }).waitFor()
      await page.setViewportSize({ width: 375, height: 820 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
      const edit = row(page, a.id).getByRole('button', { name: `编辑 ${a.id}` })
      await edit.click()
      await page.getByRole('dialog', { name: `编辑用例 ${a.id}` }).waitFor()
      expect(await page.locator(':focus').getAttribute('id')).toBe('edit-scenario')
      await page.keyboard.press('Escape')
      expect(await edit.evaluate(button => button === document.activeElement)).toBe(true)
      await row(page, a.id).getByRole('checkbox').check()
      await page.getByText('已选 1 条', { exact: true }).waitFor()
      await page.getByRole('button', { name: '复制 IDE 指令' }).click()
      await page.getByText('已复制。请粘贴到 IDE 对话中。').waitFor()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(JSON.stringify({
        mode: 'all',
        ids: [a.id],
      }))
      await page.getByRole('button', { name: '清除选择' }).click()
      expect(await row(page, a.id).getByRole('checkbox').isChecked()).toBe(false)
      expect(client.protocolErrors).toEqual([])
    }
    finally {
      await browser.close()
      await client.close()
      await web.close()
      await fixture.cleanup()
    }
  })
})

function secondTest(id: string, expected: number): string {
  return `import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('[${id}] second assertion', () => { appendFileSync('ran', 'B'); expect(1).toBe(${expected}); });`
}
