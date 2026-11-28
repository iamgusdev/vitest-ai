import { z } from 'zod'
import { batchInput, batchTarget, MAX_CASES } from '../cases/schemas'
import { MAX_FILES, MAX_TIMEOUT_MS } from './constants'

const workspacePath = z.string().trim().min(1).max(1024).describe('An existing file path relative to the configured workspace root.')
const project = z.string().min(1).max(200).optional().describe('Native Vitest project filter, including * wildcards.')
const limit = z.number().int().min(1).max(MAX_FILES).optional().describe('Maximum number of detail rows returned.')
const timeoutMs = z.number().int().min(100).max(MAX_TIMEOUT_MS).optional().describe('Wall-clock timeout for the operation, including Vitest startup.')
const files = z.array(workspacePath).min(1).max(100).optional().describe('Exact workspace-relative paths of existing files. Omit to use the project selection.')

const selection = { files, project, limit, timeoutMs }

export const contextInput = z.strictObject({ source: workspacePath, project, timeoutMs })
export const listInput = z.strictObject(selection)
export const runInput = z.strictObject({
  ...selection,
  namePattern: z.string().min(1).max(256).optional().describe('Vitest test-name regular expression. Suites and tests are joined with " > ".'),
  report: z.boolean().default(true).describe('Generate a native Vitest HTML result and return a private loopback URL when a matching @vitest/ui is installed. Set false to disable.'),
})

export const vitestError = z.object({
  message: z.string(),
  name: z.string().optional(),
  stack: z.string().optional(),
  diff: z.string().optional(),
  assertion: z.object({
    expected: z.string(),
    actual: z.string(),
  }).optional(),
  file: z.string().optional(),
  project: z.string().optional(),
})

export const caseDetail = z.object({
  id: z.string(),
  file: z.string(),
  project: z.string(),
  name: z.string(),
  state: z.enum([
    'pending',
    'passed',
    'failed',
    'skipped',
  ]),
  location: z.object({
    line: z.number(),
    column: z.number(),
  }).optional(),
  durationMs: z.number().optional(),
  errors: z.array(vitestError).optional(),
  logs: z.array(z.object({
    type: z.enum(['stdout', 'stderr']),
    content: z.string(),
  })).optional(),
  logsTruncated: z.literal(true).optional(),
})

const workspace = z.strictObject({
  root: z.string(),
  config: z.string().optional(),
})

export const workerInput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('batch'),
    workspace,
    input: batchInput,
    targets: z.array(batchTarget).min(1).max(MAX_CASES),
    reportDirectory: z.string().optional(),
  }),
  z.strictObject({
    kind: z.literal('context'),
    workspace,
    input: contextInput,
  }),
  z.strictObject({
    kind: z.literal('list'),
    workspace,
    input: listInput,
  }),
  z.strictObject({
    kind: z.literal('run'),
    workspace,
    input: runInput,
    reportDirectory: z.string().optional(),
  }),
])

const problemKinds = [
  'invalid_input',
  'missing_vitest',
  'unsupported_version',
  'startup_error',
  'runner_error',
  'timeout',
  'cancelled',
  'busy',
] as const
export const problem = z.object({
  status: z.enum(problemKinds),
  message: z.string(),
  details: z.string().optional(),
  recommendations: z.array(z.object({
    code: z.enum(problemKinds),
    action: z.string(),
  })).optional(),
})

export const workerOutput = z.union([
  z.object({
    ok: z.literal(true),
    result: z.record(z.string(), z.unknown()),
  }),
  z.object({
    ok: z.literal(false),
    error: problem,
  }),
])
