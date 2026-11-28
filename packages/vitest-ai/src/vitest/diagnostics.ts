import type { TestCase, TestModule, TestRunResult } from 'vitest/node'
import type { CaseDetail, Problem, RunSummary, VitestError } from './types'
import { z } from 'zod'
import { workspaceRelative } from '../workspace'
import { MAX_ERROR_LENGTH, MAX_ERRORS } from './constants'

const MAX_CASE_LOGS = 10
const MAX_CASE_LOG_CHARS = 2000

const errorFields = z.object({
  name: z.string().optional(),
  message: z.string().optional(),
  stack: z.string().optional(),
  diff: z.string().optional(),
})

type RunRecommendation
  = | { code: 'assertion_mismatch' | 'test_error', testIndex: number, action: string }
    | { code: 'suite_error' | 'unhandled_error', errorIndex: number, action: string }
    | { code: Exclude<RunSummary['status'], 'passed'>, action: string }

const runActions = {
  assertion_mismatch: 'Compare the assertion and its expected and actual values with the intended behavior. Fix the implementation if it violates that behavior. Correct the fixture or expectation if the test describes the wrong behavior. Then rerun this test.',
  test_error: 'Start at the first relevant workspace frame in the stack trace. Check the failing call, its inputs, and its fixtures or mocks. Fix the cause and rerun this test.',
  suite_error: 'Open the reported test file and the first relevant stack frame. Resolve the import, collection, or setup error before rerunning the suite.',
  unhandled_error: 'Trace the unhandled error to its first workspace stack frame. Check rejected promises and asynchronous setup or teardown, then rerun the affected tests.',
  failed: 'Check the native report if available. Rerun files or projects separately to isolate the failing suite.',
  skipped: 'Check skip and todo markers, conditional skips, and project settings. Enable the tests that are expected to run and rerun the selection.',
  no_tests: 'Use vitest_list to check discovery and review the files, project, and namePattern filters. Rerun with a selection that matches the intended tests.',
} satisfies Record<RunRecommendation['code'], string>

const operationActions: Record<Problem['status'], string> = {
  invalid_input: 'Check that selected files exist inside the workspace and that the project filter and test name pattern are valid.',
  missing_vitest: 'Install the Vitest version shown in the error in the selected workspace, then rerun the tests.',
  unsupported_version: 'Align the installed Vitest and Vite versions with the versions shown in the error, then rerun the tests.',
  startup_error: 'Start with the reported startup error. Check the selected Vitest configuration, its imports, and its dependencies before rerunning.',
  runner_error: 'Inspect the reported worker diagnostic and rerun the smallest relevant set of files to isolate the execution failure.',
  timeout: 'Run the affected file on its own. Check for unresolved promises, timers, or setup and teardown that never finish. Raise timeoutMs if the expected run legitimately needs more time.',
  cancelled: 'Rerun the same selection when you are ready to let the test run finish.',
  busy: 'Wait for the active operation to finish, then retry the selection.',
}

export function withRunRecommendation(error: Problem): Problem {
  return {
    ...error,
    recommendations: [
      { code: error.status, action: operationActions[error.status] },
    ],
  }
}

export function recommendationsForRun({ status, tests, errors }: RunSummary): RunRecommendation[] | undefined {
  if (status === 'passed')
    return

  const recommendations: RunRecommendation[] = errors.map((error, errorIndex) => {
    const code = error.file ? 'suite_error' : 'unhandled_error'
    return { code, errorIndex, action: runActions[code] }
  })
  tests.forEach((test, testIndex) => {
    if (test.state !== 'failed')
      return

    const error = test.errors?.[0]
    const code = error?.assertion || error?.name === 'AssertionError'
      ? 'assertion_mismatch'
      : 'test_error'
    recommendations.push({ code, testIndex, action: runActions[code] })
  })
  return recommendations.length
    ? recommendations
    : [
        { code: status, action: runActions[status] },
      ]
}

export function errorText(error: unknown): string {
  if (typeof error === 'string')
    return error.slice(0, MAX_ERROR_LENGTH)

  const parsed = errorFields.safeParse(error)
  return parsed.success && parsed.data.message
    ? parsed.data.message.slice(0, MAX_ERROR_LENGTH)
    : 'Unknown Vitest error.'
}

export function assertionEvidence(error: unknown): VitestError['assertion'] {
  if (!error || typeof error !== 'object' || !('expected' in error) || !('actual' in error))
    return
  const { expected, actual } = error
  const simple = (value: unknown): boolean => ['string', 'number', 'boolean'].includes(typeof value) || value === null
  if (simple(expected) && simple(actual)) {
    return {
      expected: String(expected).slice(0, 500),
      actual: String(actual).slice(0, 500),
    }
  }
}

function describeError(error: unknown): VitestError {
  const parsed = errorFields.safeParse(error)
  if (!parsed.success) {
    return {
      message: errorText(error),
    }
  }

  const { name, stack, diff } = parsed.data
  return {
    name: name?.slice(0, 100),
    message: errorText(error),
    stack: stack?.slice(0, MAX_ERROR_LENGTH),
    diff: diff?.slice(0, MAX_ERROR_LENGTH),
    assertion: assertionEvidence(error),
  }
}

function* moduleErrors(module: TestModule, file: string): Generator<VitestError> {
  for (const suite of [
    module,
    ...module.children.allSuites(),
  ]) {
    for (const error of suite.errors()) {
      yield {
        file,
        project: module.project.name,
        ...describeError(error),
      }
    }
  }
}

function failedLogs(test: TestCase): Pick<CaseDetail, 'logs' | 'logsTruncated'> {
  const source = test.logs()
  const logs: NonNullable<CaseDetail['logs']> = []
  let remaining = MAX_CASE_LOG_CHARS
  let logsTruncated: true | undefined
  for (const { type, content } of source.slice(-MAX_CASE_LOGS).reverse()) {
    const tail = content.slice(-remaining)
    logs.push({ type, content: tail })
    remaining -= tail.length
    if (tail.length < content.length)
      logsTruncated = true
    if (remaining === 0)
      break
  }
  return {
    logs: logs.length
      ? logs.reverse()
      : undefined,
    logsTruncated: logs.length < source.length
      ? true
      : logsTruncated,
  }
}

export function describeTest(test: TestCase, file: string): CaseDetail {
  const result = test.result()
  return {
    id: test.id,
    file,
    project: test.project.name,
    name: test.fullName.slice(0, 500),
    state: result.state,
    location: test.location,
    durationMs: test.diagnostic()?.duration,
    errors: result.errors?.slice(0, 2).map(describeError),
    ...(result.state === 'failed'
      ? failedLogs(test)
      : {}),
  }
}

function runStatus(summary: Pick<RunSummary['summary'], 'failed' | 'errors' | 'passed'>, modules: TestModule[], matched: boolean): RunSummary['status'] {
  if (summary.failed || summary.errors || modules.some(module => !module.ok()))
    return 'failed'
  if (summary.passed)
    return 'passed'
  return matched ? 'skipped' : 'no_tests'
}

export function summarizeRun(root: string, run: TestRunResult, limit: number, pattern?: RegExp): RunSummary {
  const summary = {
    files: run.testModules.length,
    passed: 0,
    failed: 0,
    skipped: 0,
    pending: 0,
    errors: 0,
  }
  const failures: CaseDetail[] = []
  const otherTests: CaseDetail[] = []
  const rowsByState = {
    failed: failures,
    passed: otherTests,
    skipped: otherTests,
    pending: otherTests,
  }
  const errors = run.unhandledErrors.slice(0, MAX_ERRORS).map(describeError)
  summary.errors = run.unhandledErrors.length
  let matched = false

  for (const module of run.testModules) {
    const file = workspaceRelative(root, module.moduleId)
    if (!file)
      continue

    for (const error of moduleErrors(module, file)) {
      summary.errors++
      if (errors.length < MAX_ERRORS)
        errors.push(error)
    }

    for (const test of module.children.allTests()) {
      const { state } = test.result()
      matched ||= pattern?.test(test.fullName) ?? true
      summary[state]++
      const rows = rowsByState[state]
      if (rows.length < limit)
        rows.push(describeTest(test, file))
    }
  }

  const tests = [
    ...failures,
    ...otherTests,
  ].slice(0, limit)
  const executed = summary.passed + summary.failed
  const total = executed + summary.skipped + summary.pending
  return {
    status: runStatus(summary, run.testModules, matched),
    summary: {
      ...summary,
      total,
      executed,
      passRatePercent: executed > 0
        ? (summary.passed / executed) * 100
        : null,
    },
    tests,
    errors,
    truncated: tests.length < total || errors.length < summary.errors,
  }
}
