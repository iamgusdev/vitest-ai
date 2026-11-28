import type { TestResult } from 'vitest/node'
import type { z } from 'zod'
import type { caseDetail, problem, vitestError, workerInput, workerOutput } from './schemas'

export type WorkerInput = z.infer<typeof workerInput>
export type WorkerOutput = z.infer<typeof workerOutput>
export type Problem = z.infer<typeof problem>
export type Workspace = WorkerInput['workspace']

export type PreparedRequest
  = | { kind: 'context', source: string }
    | { kind: 'list', files: Set<string>, limit: number }
    | { kind: 'run', files: Set<string>, limit: number, pattern?: RegExp }

export interface ProjectContext {
  name: string
  root?: string
  configFiles: string[]
  setupFiles: string[]
  globalSetup: string[]
  environment: string
  globals: boolean
  browser: boolean
}

export type VitestError = z.infer<typeof vitestError>
export type CaseDetail = z.infer<typeof caseDetail>

export interface RunSummary {
  status: 'passed' | 'failed' | 'skipped' | 'no_tests'
  summary: Record<TestResult['state'] | 'files' | 'errors' | 'total' | 'executed', number> & {
    passRatePercent: number | null
  }
  tests: CaseDetail[]
  errors: VitestError[]
  truncated: boolean
}

export interface FileMatch {
  file: string
  project: string
}

export interface ReportLink {
  url: string
  path: string
}
