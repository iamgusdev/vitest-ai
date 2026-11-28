import { z } from 'zod'
import { MAX_TIMEOUT_MS } from '../vitest/constants'

export const CASE_ROUTE = '/__vitest-ai__/cases'
export const MANIFEST = 'vitest-ai.cases.yml'
export const MAX_CASES = 200
export const MAX_BODY = 1024 * 1024
export const caseId = z.string().regex(/^CASE-[A-Z0-9][A-Z0-9-]{0,31}$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)

const workspacePath = z.string().trim().min(1).max(500).refine(
  path => !/^[~/]|\\|^[A-Z]:/i.test(path)
    && !Array.from(path).some(char => char.charCodeAt(0) < 32)
    && path.split('/').every(part => part && !['.', '..', '.git', 'node_modules'].includes(part)),
  'Use a path relative to the workspace.',
)

const caseBinding = z.strictObject({
  file: workspacePath,
  project: z.string().max(200).optional(),
})

export const caseFields = z.strictObject({
  scenario: z.string().trim().min(1).max(2000),
  expected: z.string().trim().max(2000),
  module: workspacePath.optional(),
  binding: caseBinding.optional(),
})

export const savedCase = caseFields.extend({
  id: caseId,
  revision: z.uuid(),
})
const editedCase = caseFields.extend({
  id: caseId.optional(),
})
export const manifestSchema = z.strictObject({
  version: z.literal(1),
  cases: z.array(savedCase).max(MAX_CASES),
})
export const caseEdits = z.strictObject({
  token: digest,
  cases: z.array(editedCase).min(1).max(MAX_CASES),
})
export const previewInput = z.strictObject({
  text: z.string().trim().min(1).max(60_000),
})

const runOptions = {
  timeoutMs: z.number().int().min(100).max(MAX_TIMEOUT_MS).optional(),
  report: z.boolean().default(true),
}

export const batchInput = z.strictObject({
  ids: z.array(caseId).min(1).max(MAX_CASES).optional().describe('Restrict the operation to these exact case IDs.'),
  mode: z.enum(['all', 'changed', 'unverified']).default('all').describe('Changed selects stale bindings. Unverified selects cases without a current pass.'),
  ...runOptions,
})

export const caseRunInput = z.strictObject({
  id: caseId.describe('The exact checklist ID to run.'),
  ...runOptions,
})

export const batchTarget = z.strictObject({ id: caseId, binding: caseBinding })
const executionStatus = z.enum([
  'passed',
  'failed',
  'skipped',
  'no_match',
  'duplicate',
  'error',
  'timeout',
  'cancelled',
])
export const outcomeSchema = z.strictObject({
  id: caseId,
  status: executionStatus,
  message: z.string().max(2400).optional(),
  location: z.object({
    line: z.number(),
    column: z.number(),
  }).optional(),
  title: z.string().max(600).optional(),
  failureKind: z.enum(['assertion', 'test_error']).optional(),
  assertion: z.object({
    expected: z.string().max(500),
    actual: z.string().max(500),
  }).optional(),
})
export const batchRun = z.strictObject({
  id: z.uuid(),
  startedAt: z.number(),
  report: z.boolean(),
  executedTests: z.number().int().nonnegative().optional(),
  results: z.array(outcomeSchema.extend({
    revision: digest,
    source: digest.nullable(),
  })).max(MAX_CASES),
})
