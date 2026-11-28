import type { Writable } from 'node:stream'
import type { Reporter, TestCase } from 'vitest/node'
import { workspaceRelative } from '../workspace'
import { describeTest } from './diagnostics'

export function reportCaseProgress(root: string, output: Writable): Reporter {
  const reported = new Set<string>()

  async function report(test: TestCase): Promise<void> {
    if (reported.has(test.id))
      return
    const file = workspaceRelative(root, test.module.moduleId)
    if (!file)
      return

    reported.add(test.id)
    const row = JSON.stringify(describeTest(test, file))
    await new Promise<void>((resolve, reject) => {
      output.write(`${row}\n`, error => error
        ? reject(error)
        : resolve())
    })
  }

  return {
    async onTestCaseResult(test) {
      if (test.result().state !== 'pending')
        await report(test)
    },
    async onTestRunEnd(modules) {
      for (const module of modules) {
        for (const test of module.children.allTests())
          await report(test)
      }
    },
  }
}
