import { expect, it } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page, userEvent } from 'vitest/browser'
import { createMemoryHistory } from 'vue-router'
import App from '../src/App.vue'
import { createAppRouter } from '../src/router'
import 'element-plus/dist/index.css'
import '../src/style.css'

async function openApp(path = '/') {
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  await render(App, {
    global: {
      plugins: [router],
      stubs: { transition: false },
    },
  })
}

const navigation = page.getByRole('navigation', { name: '主导航' })
const statusFilter = page.getByRole('radiogroup', { name: '工单状态' })
const count = page.getByRole('status')
const exportTicket = page.getByRole('row', { name: /导出巡检记录/ })

it('[CASE-OVERVIEW] 概览统计与初始工单状态一致', async () => {
  await openApp()

  await expect.element(page.getByRole('heading', { name: '工单概览' })).toBeVisible()
  const summary = page.getByRole('region', { name: '工单统计' })
  await expect.element(summary.getByRole('link', { name: /^全部工单\s*4$/ })).toBeVisible()
  await expect.element(summary.getByRole('link', { name: /^待处理\s*3$/ })).toBeVisible()
  await expect.element(summary.getByRole('link', { name: /^已完成\s*1$/ })).toBeVisible()
})

it('[CASE-NAVIGATION] 从待处理统计打开筛选后的列表', async () => {
  await openApp()
  await page.getByRole('link', { name: /^待处理\s*3$/ }).click()

  await expect.element(page.getByRole('heading', { name: '工单列表' })).toBeVisible()
  await expect.element(statusFilter.getByRole('radio', { name: '待处理' })).toBeChecked()
  await expect.element(count).toHaveTextContent('3 张工单')
  await expect.element(exportTicket).toBeVisible()
  await expect.element(page.getByRole('row', { name: /更新仓库值班安排/ })).not.toBeInTheDocument()
})

it('[CASE-SEARCH] 搜索工单并在清空后恢复列表', async () => {
  await openApp('/tickets')
  const search = page.getByRole('searchbox', { name: '搜索工单' })
  await search.fill('导出')

  await expect.element(count).toHaveTextContent('1 张工单')
  await expect.element(exportTicket).toBeVisible()
  await expect.element(page.getByRole('row', { name: /补充资产分类选项/ })).not.toBeInTheDocument()

  await search.fill('不存在的工单')
  await expect.element(page.getByText('没有符合条件的工单')).toBeVisible()
  await search.fill('')
  await expect.element(count).toHaveTextContent('4 张工单')
  await expect.element(exportTicket).toBeVisible()
})

it('[CASE-REQUIRED] 空白标题无法通过键盘提交', async () => {
  await openApp('/tickets')
  await page.getByRole('button', { name: '新建工单' }).click()
  const dialog = page.getByRole('dialog', { name: '新建工单' })
  const title = dialog.getByRole('textbox', { name: '工单标题（必填）' })
  await title.fill('   ')
  await userEvent.keyboard('{Enter}')

  await expect.element(dialog).toBeVisible()
  await expect.element(dialog.getByText('请输入工单标题')).toBeVisible()
  await expect.element(title).toHaveFocus()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect.element(count).toHaveTextContent('4 张工单')
})

it('[CASE-CREATE] 新建高优先级工单并显示在全部列表', async () => {
  await openApp('/tickets?status=done')
  await expect.element(statusFilter.getByRole('radio', { name: '已完成' })).toBeChecked()
  await page.getByRole('button', { name: '新建工单' }).click()
  const dialog = page.getByRole('dialog', { name: '新建工单' })
  await dialog.getByRole('textbox', { name: '工单标题（必填）' }).fill('  校准会议室投影仪  ')
  await dialog.getByText('高', { exact: true }).click()
  await dialog.getByRole('button', { name: '创建工单' }).click()

  await expect.element(dialog).not.toBeInTheDocument()
  await expect.element(statusFilter.getByRole('radio', { name: '全部' })).toBeChecked()
  const ticket = page.getByRole('row', { name: /校准会议室投影仪/ })
  const title = ticket.getByText('校准会议室投影仪', { exact: true })
  await expect.element(title).toBeVisible()
  expect(title.element().textContent).toBe('校准会议室投影仪')
  await expect.element(ticket.getByRole('cell', { name: '高', exact: true })).toBeVisible()
  await expect.element(ticket.getByRole('cell', { name: '待处理' })).toBeVisible()

  await navigation.getByRole('link', { name: '概览' }).click()
  await expect.element(page.getByRole('link', { name: /^全部工单\s*5$/ })).toBeVisible()
})

it('[CASE-COMPLETE] 完成工单后列表与概览同步更新', async () => {
  await openApp('/tickets?status=open')
  await exportTicket.getByRole('button', { name: '标记完成' }).click()

  await expect.element(exportTicket).not.toBeInTheDocument()
  await statusFilter.getByText('已完成', { exact: true }).click()
  await expect.element(exportTicket.getByRole('cell', { name: '已完成' })).toBeVisible()
  await expect.element(exportTicket.getByRole('button', { name: '标记完成' })).not.toBeInTheDocument()

  await navigation.getByRole('link', { name: '概览' }).click()
  await expect.element(page.getByRole('link', { name: /^待处理\s*2$/ })).toBeVisible()
  await expect.element(page.getByRole('link', { name: /^已完成\s*2$/ })).toBeVisible()
})
