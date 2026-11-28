import type { z } from 'zod'
import type { Problem, ReportLink } from '../vitest/types'
import type { batchInput, batchRun, batchTarget, caseEdits, caseFields, caseRunInput, manifestSchema, outcomeSchema, savedCase } from './schemas'

export type CaseFields = z.infer<typeof caseFields>
export type SavedCase = z.infer<typeof savedCase>
export type CaseEdits = z.infer<typeof caseEdits>
export type Manifest = z.infer<typeof manifestSchema>
export type BatchInput = z.infer<typeof batchInput>
export type BatchTarget = z.infer<typeof batchTarget>
export type CaseOutcome = z.infer<typeof outcomeSchema>
export type BatchRun = z.infer<typeof batchRun>
export type StoredOutcome = BatchRun['results'][number]
export type CaseStatus = CaseOutcome['status'] | 'needs_clarification' | 'unbound' | 'pending' | 'stale'
export type CaseRunInput = z.infer<typeof caseRunInput>
export type RunnableCase = SavedCase & { binding: NonNullable<SavedCase['binding']> }

export interface CaseRunDetails {
  report?: ReportLink
  reportError?: string
  operationError?: Problem
}

export interface CaseRunResult extends CaseRunDetails {
  outcome: CaseOutcome
}

export interface ManifestLockOwner {
  pid: number
  startedAt: string | null
}

export interface Recommendation {
  code: string
  decision: 'test_only' | 'investigate' | 'needs_confirmation' | 'environment' | 'rerun'
  action: string
  evidence: {
    caseId: string
    requirementExpected?: string
    file?: string
    project?: string
    location?: CaseOutcome['location']
    diagnostic?: string
    assertion?: CaseOutcome['assertion']
    runId?: string
    reportPath?: string
  }
}

export type Assessment
  = | { state: 'empty' | 'verified' }
    | { state: 'action_required', priority: Pick<Recommendation, 'decision' | 'action'> & { caseIds: string[] } }

export interface CaseRow extends SavedCase {
  status: CaseStatus
  recommendation?: Recommendation
  result?: CaseOutcome & { runId: string, reportPath?: string }
}

export interface BatchView {
  manifest: string
  token: string
  cases: CaseRow[]
  summary: Partial<Record<CaseStatus, number>>
  assessment: Assessment
  latestRun?: { id: string, executedTests: number }
}
