import type { TestCase, TestModule, TestRunResult, TestSpecification, Vitest } from 'vitest/node'
import type { BatchTarget, CaseOutcome } from '../types'
import { assertionEvidence, errorText, summarizeRun } from '../../vitest/diagnostics'
import { findSpecifications } from '../../vitest/discovery'
import { requestedFile, workspaceFile } from '../../workspace'

interface Selection {
  id: string
  file?: string
  project?: string
}

function matches(root: string, selection: Selection, module: TestModule | TestSpecification): boolean {
  return selection.file !== undefined && selection.file === workspaceFile(root, module.moduleId)
    && (selection.project === undefined || selection.project === module.project.name)
}

function caseTests(selection: Selection, modules: TestModule[]): TestCase[] {
  const marker = `[${selection.id}]`
  return modules.flatMap(module => Array.from(module.children.allTests()).filter(test => test.name.includes(marker)))
}

function collectionError(run: TestRunResult, modules: TestModule[]): unknown {
  return run.unhandledErrors[0] ?? modules.flatMap(module => [
    module,
    ...module.children.allSuites(),
  ].flatMap(suite => suite.errors()))[0]
}

function matchTest(root: string, run: TestRunResult, selection: Selection): TestCase | CaseOutcome {
  const { id } = selection
  const modules = run.testModules.filter(module => matches(root, selection, module))
  const error = collectionError(run, modules)
  if (error) {
    return {
      id,
      status: 'error',
      message: errorText(error),
    }
  }

  const tests = caseTests(selection, modules)
  const test = tests[0]
  if (!test)
    return { id, status: 'no_match', message: `No test title contains [${id}] in the bound file and project.` }

  if (tests.length > 1 || (test.name.match(/\[CASE-[A-Z0-9-]+\]/g)?.length ?? 0) !== 1)
    return { id, status: 'duplicate', message: 'Use one test with one case marker in the bound file and project.' }

  return test
}

function finalOutcome(result: TestCase | CaseOutcome, id: string, expectedTitle: string): CaseOutcome {
  if (!('fullName' in result))
    return result

  if (result.fullName !== expectedTitle)
    return { id, status: 'error', message: 'The test title changed between collection and execution.' }

  const state = result.result()
  const error = state.errors?.[0]
  const assertion = assertionEvidence(error)
  return {
    id,
    status: state.state === 'pending'
      ? 'error'
      : state.state,
    message: state.errors?.length
      ? errorText(state.errors[0])
      : undefined,
    location: result.location,
    title: result.fullName.slice(0, 600),
    assertion,
    failureKind: state.state === 'failed'
      ? (assertion || error?.name === 'AssertionError'
          ? 'assertion'
          : 'test_error')
      : undefined,
  }
}

export async function runNativeBatch(vitest: Vitest, root: string, targets: BatchTarget[]): Promise<Record<string, unknown>> {
  const selection: Selection[] = targets.map(target => ({
    id: target.id,
    file: requestedFile(root, target.binding.file),
    project: target.binding.project,
  }))
  const files = new Set(selection.flatMap(row => row.file
    ? [row.file]
    : []))
  const specifications = files.size
    ? await findSpecifications(vitest, root, files)
    : []
  const scoped = specifications.filter(spec => spec.pool !== 'typescript' && selection.some(row => matches(root, row, spec)))
  const collection = scoped.length
    ? await vitest.collectTests(scoped)
    : { testModules: [], unhandledErrors: [] }
  const results = new Map<string, CaseOutcome>()
  const selected = new Map<string, TestCase>()
  const modules = new Map<TestModule, string[]>()

  for (const row of selection) {
    const match = matchTest(root, collection, row)
    if (!('fullName' in match)) {
      results.set(row.id, match)
      continue
    }
    selected.set(row.id, match)
    const names = modules.get(match.module) ?? []
    names.push(match.fullName)
    modules.set(match.module, names)
  }

  if (!modules.size) {
    return {
      batchResults: Array.from(results.values()),
      executed: false,
    }
  }

  await vitest.standalone()
  const run = await vitest.runTestSpecifications(Array.from(modules, ([module, testNames]) => module.project.createSpecification(
    module.moduleId,
    { testNames },
    scoped.find(spec => spec.moduleId === module.moduleId && spec.project === module.project)?.pool,
  )))

  for (const row of selection) {
    const match = selected.get(row.id)
    if (match)
      results.set(row.id, finalOutcome(matchTest(root, run, row), row.id, match.fullName))
  }

  const summary = summarizeRun(root, run, 50)
  return {
    ...summary,
    executedTests: summary.summary.passed + summary.summary.failed,
    batchResults: Array.from(results.values()),
    executed: true,
  }
}
