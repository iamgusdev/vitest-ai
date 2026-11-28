// @env browser
import type { BatchView, CaseFields, CaseRow, CaseStatus } from '../types'

const base = '/__vitest-ai__/cases'
const labels: Record<CaseStatus, string> = {
  needs_clarification: '待澄清',
  unbound: '未绑定',
  pending: '待运行',
  stale: '待重跑',
  passed: '通过',
  failed: '失败',
  skipped: '跳过',
  no_match: '无匹配',
  duplicate: '重复匹配',
  error: '执行错误',
  timeout: '超时',
  cancelled: '取消',
}

function element<T extends HTMLElement>(id: string): T {
  const node = document.querySelector<T>(`#${id}`)
  if (!node)
    throw new Error(`Missing ${id}.`)
  return node
}

const importPanel = element<HTMLDialogElement>('import-panel')
const importForm = element<HTMLFormElement>('import-form')
const intake = element<HTMLTextAreaElement>('intake')
const previewForm = element<HTMLFormElement>('preview-form')
const previewList = element('preview-list')
const editPanel = element<HTMLDialogElement>('edit-panel')
const notice = element('notice')
const cases = element('cases')
const selected = new Set<string>()
const selectAll = element<HTMLInputElement>('select-all')
const fallback = element('clipboard-fallback')
let view: BatchView | undefined
let statusFilter: CaseStatus | 'all' | 'priority' = 'all'
const mainStatuses: CaseStatus[] = [
  'passed',
  'failed',
  'needs_clarification',
  'unbound',
  'pending',
  'stale',
]
const otherStatuses: CaseStatus[] = [
  'skipped',
  'no_match',
  'duplicate',
  'error',
  'timeout',
  'cancelled',
]
let draft: { scenario: HTMLTextAreaElement, expected: HTMLTextAreaElement }[] = []
let editing: CaseRow | undefined
let working = false

function announce(message: string, failed = false, target = notice): void {
  target.textContent = message
  target.toggleAttribute('data-error', failed)
}

async function request<T>(path: string, payload?: unknown): Promise<T> {
  const response = await fetch(`${base}/${path}`, payload === undefined
    ? undefined
    : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
  if (!response.ok) {
    const body: { error?: string } = await response.json()
    throw new Error(body.error ?? `HTTP ${response.status}`)
  }
  return response.json()
}

function once(action: () => Promise<void>): void {
  if (working)
    return
  working = true
  void action().catch((error: unknown) => {
    announce(error instanceof Error
      ? error.message
      : '操作失败。', true, document.querySelector<HTMLElement>('dialog[open] .notice') ?? notice)
  }).finally(() => {
    working = false
  })
}

function text<K extends keyof HTMLElementTagNameMap>(tag: K, value: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.textContent = value
  if (className)
    node.className = className
  return node
}

function link(name: string, path: string): HTMLAnchorElement {
  const node = text('a', name)
  node.href = path
  node.target = '_blank'
  node.rel = 'noopener noreferrer'
  return node
}

function visibleRows(): CaseRow[] {
  const rows = view?.cases ?? []
  if (statusFilter === 'priority' && view?.assessment.state === 'action_required') {
    const ids = new Set(view.assessment.priority.caseIds)
    return rows.filter(row => ids.has(row.id))
  }
  return statusFilter === 'all'
    ? rows
    : rows.filter(row => row.status === statusFilter)
}

function refreshSelection(rows = visibleRows()): void {
  const count = rows.filter(row => selected.has(row.id)).length
  selectAll.checked = count > 0 && count === rows.length
  selectAll.indeterminate = count > 0 && count < rows.length
  element('selection').hidden = rows.length === 0 && selected.size === 0
  element('select-all-field').hidden = rows.length === 0
  element('clear-selection').hidden = selected.size === 0
  element('scope-field').hidden = selected.size > 0
  element('selected-scope').textContent = selected.size > 0
    ? `已选 ${selected.size} 条`
    : ''
  fallback.hidden = true
  element('copy-notice').textContent = ''
}

function startEditing(row: CaseRow): void {
  editing = row
  announce('', false, element('edit-notice'))
  element('edit-title').textContent = `编辑用例 ${row.id}`
  element<HTMLTextAreaElement>('edit-scenario').value = row.scenario
  element<HTMLTextAreaElement>('edit-expected').value = row.expected
  element<HTMLInputElement>('edit-module').value = row.module ?? ''
  element<HTMLInputElement>('edit-file').value = row.binding?.file ?? ''
  element<HTMLInputElement>('edit-project').value = row.binding?.project ?? ''
  editPanel.showModal()
  if (row.status === 'needs_clarification')
    element('edit-expected').focus()
  if (row.status === 'unbound')
    element('edit-file').focus()
}

function renderAdvice(row: CaseRow): HTMLDetailsElement | undefined {
  const recommendation = row.recommendation
  if (!recommendation)
    return

  const details = text('details', '', 'advice')
  details.dataset.reason = recommendation.code
  details.open = statusFilter === 'priority'
  details.append(text('summary', row.status === 'failed'
    ? '失败详情'
    : '调整建议'), text('p', recommendation.action))
  const { file, location, assertion } = recommendation.evidence
  if (file && location)
    details.append(text('p', `依据文件 ${file}:${location.line}:${location.column}`))
  if (assertion)
    details.append(text('p', `断言预期 ${assertion.expected} · 实际 ${assertion.actual}`))
  if (row.result?.message)
    details.append(text('p', row.result.message, 'message'))
  return details
}

function bindingLink(label: string, path: string, url: string): HTMLElement {
  const entry = text('p', '', 'binding')
  entry.append(text('span', label, 'binding-kind'), link(path, url))
  return entry
}

function caseRow(row: CaseRow): HTMLTableRowElement {
  const tr = document.createElement('tr')
  tr.setAttribute('role', 'row')
  tr.dataset.caseId = row.id
  const check = document.createElement('input')
  check.type = 'checkbox'
  check.checked = selected.has(row.id)
  check.setAttribute('aria-label', `选择 ${row.id}`)
  check.addEventListener('change', () => {
    if (check.checked)
      selected.add(row.id)
    else
      selected.delete(row.id)
    refreshSelection()
  })
  const checkLabel = text('label', '', 'row-check')
  checkLabel.append(check)
  const checkCell = tr.insertCell()
  checkCell.setAttribute('role', 'cell')
  checkCell.append(checkLabel)
  const scenario = text('th', '', 'scenario-cell')
  scenario.scope = 'row'
  scenario.setAttribute('role', 'rowheader')
  scenario.append(
    text('span', row.id, 'case-id'),
    text('div', row.scenario, 'scenario'),
    text('p', row.expected || '等待补充预期', 'expected'),
  )
  tr.append(scenario)

  const binding = tr.insertCell()
  binding.className = 'binding-cell'
  binding.setAttribute('role', 'cell')
  if (row.module)
    binding.append(bindingLink('源码', row.module, `${base}/source?id=${row.id}&kind=module`))
  if (row.binding) {
    const entry = bindingLink('测试文件', row.binding.file, `${base}/source?id=${row.id}&kind=test`)
    if (row.binding.project)
      entry.append(text('span', `项目 ${row.binding.project}`, 'binding-kind'))
    binding.append(entry)
  }
  if (!row.module && !row.binding) {
    binding.classList.add('is-empty')
    binding.append(text('span', '暂无关联', 'muted'))
  }

  const result = tr.insertCell()
  result.className = 'result-cell'
  result.setAttribute('role', 'cell')
  const status = text('span', labels[row.status], 'status')
  status.dataset.status = row.status
  result.append(status)
  if (row.result?.reportPath) {
    const report = link('Vitest 报告', row.result.reportPath)
    report.className = 'report-link'
    result.append(report)
  }
  const advice = renderAdvice(row)
  if (advice)
    result.append(advice)
  else if (row.result?.message)
    result.append(text('p', row.result.message, 'message'))

  const actionLabel = row.status === 'needs_clarification'
    ? '补充预期'
    : row.status === 'unbound'
      ? '关联测试'
      : '编辑'
  const edit = text('button', actionLabel, 'edit-action')
  edit.type = 'button'
  edit.setAttribute('aria-haspopup', 'dialog')
  edit.setAttribute('aria-label', `${actionLabel} ${row.id}`)
  edit.addEventListener('click', () => startEditing(row))
  const action = tr.insertCell()
  action.setAttribute('role', 'cell')
  action.append(edit)
  return tr
}

function counter(status: CaseStatus | 'all', count: number, compact = false): HTMLButtonElement {
  const label = status === 'all'
    ? '全部用例'
    : labels[status]
  const button = text('button', '', compact ? undefined : 'metric')
  button.type = 'button'
  button.setAttribute('aria-label', `${label} ${count}${status === 'all'
    ? ' 条'
    : ''}`)
  button.setAttribute('aria-pressed', String(statusFilter === status))
  if (status !== 'all')
    button.dataset.status = status
  if (compact)
    button.textContent = `${label} ${count}`
  else
    button.append(text('span', label, 'metric-label'), text('strong', String(count), 'metric-value'))
  button.addEventListener('click', () => {
    statusFilter = status
    if (view)
      render(view)
    document.querySelector<HTMLButtonElement>('#status-overview button[aria-pressed=true]')?.focus()
  })
  return button
}

function render(next: BatchView): void {
  view = next
  if (statusFilter === 'priority' && next.assessment.state !== 'action_required')
    statusFilter = 'all'
  const ids = new Set(next.cases.map(row => row.id))
  for (const id of selected) {
    if (!ids.has(id))
      selected.delete(id)
  }
  const rows = visibleRows()
  const hasCases = next.cases.length > 0
  cases.replaceChildren(...rows.map(caseRow))
  element('loading').hidden = true
  element<HTMLButtonElement>('import-button').disabled = false
  element('case-list').hidden = false
  element('status-overview').hidden = !hasCases
  element('ide-actions').hidden = !hasCases
  element('table-wrap').hidden = rows.length === 0
  element('empty').hidden = rows.length > 0
  element('empty-title').textContent = hasCases ? '当前筛选下没有用例' : '还没有用例'
  element('empty-description').textContent = hasCases
    ? '选择「全部用例」可回到完整清单。'
    : '从上方导入需求，每行写一个场景。预期可以稍后补充。'
  element('summary').replaceChildren(
    counter('all', next.cases.length),
    ...mainStatuses.filter(status => next.summary[status] || statusFilter === status)
      .map(status => counter(status, next.summary[status] ?? 0)),
  )
  const extra = otherStatuses.filter(status => next.summary[status] || statusFilter === status)
  const extraGroup = element('other-statuses')
  extraGroup.hidden = extra.length === 0
  extraGroup.replaceChildren(...extra.map(status => counter(status, next.summary[status] ?? 0, true)))
  const priority = next.assessment.state === 'action_required'
    ? next.assessment.priority
    : undefined
  element('priority').hidden = !priority
  if (priority) {
    element('priority-text').textContent = priority.action
    const button = element('priority-button')
    button.textContent = `查看优先条目 (${priority.caseIds.length})`
    button.setAttribute('aria-pressed', String(statusFilter === 'priority'))
  }
  const latestRun = element('latest-run')
  latestRun.hidden = !hasCases
  latestRun.textContent = next.latestRun
    ? `最近一次 Vitest 运行：实际执行 ${next.latestRun.executedTests} 条测试`
    : '最近一次 Vitest 运行：暂无'
  refreshSelection(rows)
}

async function refresh(): Promise<void> {
  try {
    render(await request<BatchView>('data'))
  }
  finally {
    element('loading').hidden = true
  }
}

function previewField(name: string, value: string, required = false): [HTMLLabelElement, HTMLTextAreaElement] {
  const label = text('label', name)
  const control = document.createElement('textarea')
  control.value = value
  control.required = required
  control.maxLength = 2000
  control.rows = 2
  label.append(control)
  return [label, control]
}

function showPreview(rows: CaseFields[]): void {
  previewList.replaceChildren()
  draft = rows.map((data, index) => {
    const [scenarioLabel, scenario] = previewField(`场景 ${index + 1}`, data.scenario, true)
    const [expectedLabel, expected] = previewField(`预期 ${index + 1}`, data.expected)
    expected.placeholder = '待澄清'
    const row = text('div', '', 'preview-row')
    row.append(scenarioLabel, expectedLabel)
    previewList.append(row)
    return { scenario, expected }
  })
  element('import-title').textContent = `预览 ${rows.length} 条需求`
  importForm.hidden = true
  previewForm.hidden = false
  draft[0]?.scenario.focus()
}

function showIntake(): void {
  element('import-title').textContent = '导入需求'
  previewForm.hidden = true
  importForm.hidden = false
}

element('import-button').addEventListener('click', () => {
  announce('', false, element('import-notice'))
  importPanel.showModal()
})
for (const id of ['cancel-import', 'cancel-preview'])
  element(id).addEventListener('click', () => importPanel.close())
element('back-to-intake').addEventListener('click', () => {
  announce('', false, element('import-notice'))
  showIntake()
  intake.focus()
})
importForm.addEventListener('submit', (event) => {
  event.preventDefault()
  once(async () => {
    const { cases } = await request<{ cases: CaseFields[] }>('preview', { text: intake.value })
    showPreview(cases)
    announce('', false, element('import-notice'))
  })
})
previewForm.addEventListener('submit', (event) => {
  event.preventDefault()
  once(async () => {
    const rows = draft.map(row => ({ scenario: row.scenario.value, expected: row.expected.value }))
    const next = await request<BatchView>('data', { token: view?.token, cases: rows })
    importPanel.close()
    showIntake()
    intake.value = ''
    statusFilter = 'all'
    render(next)
    announce(`已写入 ${rows.length} 条需求。`)
  })
})
element('cancel-edit').addEventListener('click', () => {
  editPanel.close()
})
editPanel.addEventListener('close', () => {
  editing = undefined
})
element('edit-form').addEventListener('submit', (event) => {
  event.preventDefault()
  once(async () => {
    if (!editing)
      return
    const file = element<HTMLInputElement>('edit-file').value.trim()
    const edited = {
      id: editing.id,
      scenario: element<HTMLTextAreaElement>('edit-scenario').value,
      expected: element<HTMLTextAreaElement>('edit-expected').value,
      module: element<HTMLInputElement>('edit-module').value.trim() || undefined,
      binding: file
        ? { file, project: element<HTMLInputElement>('edit-project').value.trim() || undefined }
        : undefined,
    }
    const next = await request<BatchView>('data', {
      token: view?.token,
      cases: [edited],
    })
    const wasOpen = editPanel.open
    editPanel.close()
    render(next)
    if (wasOpen)
      (cases.querySelector<HTMLElement>(`[data-case-id="${edited.id}"] .edit-action`) ?? element('list-title')).focus()
    announce(`已保存 ${edited.id}。`)
  })
})
selectAll.addEventListener('change', () => {
  for (const row of visibleRows()) {
    if (selectAll.checked)
      selected.add(row.id)
    else
      selected.delete(row.id)
  }
  if (view)
    render(view)
})
element('clear-selection').addEventListener('click', () => {
  selected.clear()
  if (view)
    render(view)
  if (element('select-all-field').hidden)
    element('scope').focus()
  else
    selectAll.focus()
})
element('refresh').addEventListener('click', () => once(async () => {
  await refresh()
  announce('')
}))
element('priority-button').addEventListener('click', () => {
  statusFilter = statusFilter === 'priority'
    ? 'all'
    : 'priority'
  if (view)
    render(view)
})
element('scope').addEventListener('change', () => {
  fallback.hidden = true
  element('copy-notice').textContent = ''
})
element('copy-instructions').addEventListener('click', () => once(async () => {
  const mode = element<HTMLSelectElement>('scope').value
  const args = {
    mode,
    ids: selected.size > 0
      ? Array.from(selected)
      : undefined,
  }
  const instructions = `调用 vitest_get_batch 读取清单，按 ${JSON.stringify(args)} 选择条目。根据已有授权和调整建议，逐条核对实际源码、配置和邻近测试。缺预期时先问我。每写完一个包含唯一 [CASE-ID] 标记的 Vitest 测试，就保存该条的 YAML 绑定并立即提交验证。宿主支持资源订阅时，调用 vitest_run_case({ id })，订阅返回的 URI，并在订阅确认和每次资源更新后读取结果。运行期间可以继续编写其他文件里的用例。否则逐条调用 vitest_run_batch({ ids: [id] })。逐条汇报结果和报告链接。根据需求和断言证据判断失败原因。`
  const control = element<HTMLTextAreaElement>('ide-instructions')
  control.value = instructions
  const feedback = element('copy-notice')
  try {
    await navigator.clipboard.writeText(instructions)
    fallback.hidden = true
    feedback.textContent = '已复制。请粘贴到 IDE 对话中。'
  }
  catch {
    fallback.hidden = false
    control.focus()
    control.select()
    feedback.textContent = '请手动复制下方选中的指令。'
  }
}))

once(refresh)
