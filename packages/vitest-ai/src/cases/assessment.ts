import type { Assessment, CaseRow, CaseStatus, Recommendation } from './types'

const rules: Record<Exclude<CaseStatus, 'passed'>, Pick<Recommendation, 'code' | 'decision' | 'action'>> = {
  needs_clarification: { code: 'missing_expectation', decision: 'needs_confirmation', action: '先向用户确认应观察到的结果，再编写或修改测试。' },
  unbound: { code: 'missing_binding', decision: 'test_only', action: '核对真实源码、依赖、Vitest 配置及邻近测试。在已有授权下补写带此 ID 的测试并保存绑定。' },
  pending: { code: 'not_run', decision: 'rerun', action: '按此 ID 运行已绑定的测试，核对验证结果。' },
  stale: { code: 'outdated_result', decision: 'rerun', action: '检查变更后的需求、绑定和源码，再按此 ID 重跑。' },
  failed: { code: 'assertion_mismatch', decision: 'investigate', action: '在原生报告中核对断言、需求和实际行为。确认原因后再调整测试或业务代码，保留原验证意图。' },
  skipped: { code: 'test_skipped', decision: 'investigate', action: '检查跳过标记、项目配置和运行过滤，确认该场景是否应该执行。' },
  no_match: { code: 'missing_test_match', decision: 'test_only', action: '核对绑定路径、项目及标题标记。在已有授权下补写或修正此 ID 对应的测试。' },
  duplicate: { code: 'ambiguous_test_match', decision: 'test_only', action: '在绑定范围内为每个 ID 保留一个测试定义，每个标题只使用一个用例标记。' },
  error: { code: 'execution_error', decision: 'environment', action: '根据启动、收集或执行诊断检查依赖、配置和测试加载，再重新验证。' },
  timeout: { code: 'execution_timeout', decision: 'environment', action: '检查 Vitest 启动时间、测试等待条件及卡住的进程，再重新验证。' },
  cancelled: { code: 'execution_cancelled', decision: 'rerun', action: '确认可以继续运行后，重新验证此 ID 对应的测试。' },
}

const priorities: Recommendation['decision'][] = [
  'needs_confirmation',
  'environment',
  'investigate',
  'test_only',
  'rerun',
]
const priorityActions: Record<Recommendation['decision'], string> = {
  needs_confirmation: '先确认缺失的预期。',
  environment: '先解决运行阻塞。',
  investigate: '先调查已有失败或跳过的原因。',
  test_only: '补齐或修正测试绑定。',
  rerun: '运行或重跑待验证条目。',
}

export function recommendationFor(row: CaseRow): Recommendation | undefined {
  if (row.status === 'passed')
    return

  const result = row.result
  const rule = row.status === 'failed' && result?.failureKind !== 'assertion'
    ? { code: 'test_failure', decision: 'investigate' as const, action: '在原生报告中检查失败位置、触发条件和需求，再决定是否修复。' }
    : rules[row.status]
  return {
    ...rule,
    evidence: {
      caseId: row.id,
      requirementExpected: row.expected || undefined,
      file: row.binding?.file,
      project: row.binding?.project,
      location: result?.location,
      diagnostic: result?.message,
      assertion: result?.assertion,
      runId: result?.runId,
      reportPath: result?.reportPath,
    },
  }
}

export function assess(cases: CaseRow[]): Assessment {
  if (!cases.length)
    return { state: 'empty' }

  for (const decision of priorities) {
    const caseIds = cases.filter(row => row.recommendation?.decision === decision).map(row => row.id)
    if (caseIds.length) {
      return {
        state: 'action_required',
        priority: { decision, action: priorityActions[decision], caseIds },
      }
    }
  }
  return { state: 'verified' }
}
