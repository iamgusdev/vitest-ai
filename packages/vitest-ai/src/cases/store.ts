// @env node
import type { BatchRun, BatchView, CaseEdits, CaseFields, CaseRow, Manifest, ManifestLockOwner, SavedCase, StoredOutcome } from './types'
import { Buffer } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, realpathSync } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import process from 'node:process'
import { claimLock, holderGone, processIdentity, releaseLock } from '@osdlc/file-lock'
import { parseDocument, stringify } from 'yaml'
import { requestedFile } from '../workspace'
import { assess, recommendationFor } from './assessment'
import { batchRun, CASE_ROUTE, MANIFEST, manifestSchema, MAX_BODY } from './schemas'

export class CaseConflict extends Error {}

function sha(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function fields(row: CaseFields): CaseFields {
  return {
    scenario: row.scenario,
    expected: row.expected,
    module: row.module,
    binding: row.binding && { file: row.binding.file, project: row.binding.project },
  }
}

export function revisionOf(row: SavedCase): string {
  return sha(JSON.stringify([
    row.revision,
    fields(row),
  ]))
}

async function fileBytes(path: string, max: number): Promise<Buffer> {
  const info = await lstat(path)
  if (!info.isFile() || info.size > max)
    throw new Error('The file must be a regular file within the size limit.')
  const contents = await readFile(path)
  if (contents.length > max)
    throw new Error('The file is larger than the allowed size.')
  return contents
}

async function fingerprint(root: string, name: string): Promise<string | null | undefined> {
  const path = requestedFile(root, name)
  if (!path)
    return

  try {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path))
      hash.update(chunk)
    return sha(JSON.stringify([
      relative(root, path),
      hash.digest('hex'),
    ]))
  }
  catch {
    return null
  }
}

async function privateDirectory(path: string): Promise<void> {
  try {
    await mkdir(path, { mode: 0o700 })
  }
  catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST'))
      throw error
  }

  const stat = await lstat(path)
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077))
    throw new Error('The local case cache must be a private directory owned by this user.')
}

interface Snapshot {
  token: string
  manifest: Manifest
}

interface RunResult {
  run: BatchRun
  outcome: StoredOutcome
}

function resultRow(row: SavedCase, attempts: RunResult[], source: string | null): CaseRow {
  if (!row.expected)
    return { ...row, status: 'needs_clarification' }
  if (!row.binding)
    return { ...row, status: 'unbound' }

  const revision = revisionOf(row)
  const current = attempts.find(({ outcome }) => outcome.revision === revision)
  if (!current || current.outcome.source !== source || (current.outcome.status === 'passed' && source === null)) {
    return {
      ...row,
      status: attempts.length ? 'stale' : 'pending',
    }
  }

  const { run, outcome } = current
  return {
    ...row,
    status: outcome.status,
    result: {
      id: row.id,
      status: outcome.status,
      message: outcome.message,
      location: outcome.location,
      title: outcome.title,
      assertion: outcome.assertion,
      failureKind: outcome.failureKind,
      runId: run.id,
      reportPath: run.report
        ? `${CASE_ROUTE}/reports/${run.id}`
        : undefined,
    },
  }
}

export class CaseStore {
  readonly root: string

  constructor(root: string, private readonly config?: string) {
    this.root = realpathSync(root)
  }

  async #directory(): Promise<string> {
    const base = join(await realpath('/tmp'), `vitest-ai-cases-${process.getuid?.()}`)
    await privateDirectory(base)
    const directory = join(base, sha(this.root))
    await privateDirectory(directory)
    return directory
  }

  async read(): Promise<Snapshot> {
    let bytes: Buffer
    try {
      bytes = await fileBytes(join(this.root, MANIFEST), MAX_BODY)
    }
    catch (error) {
      if (!missing(error))
        throw error
      return {
        token: sha('absent'),
        manifest: { version: 1, cases: [] },
      }
    }

    const document = parseDocument(bytes.toString('utf8'), { uniqueKeys: true })
    if (document.errors.length)
      throw new Error(document.errors[0]?.message ?? 'Invalid case YAML.')
    const manifest = manifestSchema.parse(document.toJS({ maxAliasCount: 0 }))
    if (new Set(manifest.cases.map(row => row.id)).size !== manifest.cases.length)
      throw new Error('The case manifest contains repeated case IDs.')
    return {
      token: sha(bytes),
      manifest,
    }
  }

  async save(edit: CaseEdits): Promise<BatchView> {
    const lockPath = join(await this.#directory(), 'manifest-write.lock')
    const lock = claimLock<ManifestLockOwner>(lockPath, {
      pid: process.pid,
      startedAt: processIdentity(process.pid),
    }, {
      isStale: holderGone<ManifestLockOwner>(owner => [
        { pid: owner.pid, startedAt: owner.startedAt ?? undefined },
      ]),
    })
    if (!lock.ok)
      throw new CaseConflict('A save is in progress. Reload the checklist and try again.')

    try {
      await this.#writeManifest(edit)
    }
    finally {
      releaseLock(lockPath, lock.token)
    }
    return this.view()
  }

  async #writeManifest(edit: CaseEdits): Promise<void> {
    const temp = join(this.root, `.vitest-ai-cases-${randomUUID()}.tmp`)
    try {
      const snapshot = await this.read()
      if (snapshot.token !== edit.token)
        throw new CaseConflict('The YAML changed. Reload the checklist before saving.')

      const current = new Map(snapshot.manifest.cases.map(row => [row.id, row]))
      const newRows: SavedCase[] = []
      const updated = new Set<string>()
      for (const row of edit.cases) {
        if (!row.id) {
          newRows.push({
            ...fields(row),
            id: `CASE-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`,
            revision: randomUUID(),
          })
          continue
        }

        const previous = current.get(row.id)
        if (!previous || updated.has(row.id))
          throw new CaseConflict(`Case ${row.id} must exist and appear once in the edit.`)
        updated.add(row.id)
        if (JSON.stringify(fields(previous)) !== JSON.stringify(fields(row))) {
          current.set(row.id, {
            ...fields(row),
            id: row.id,
            revision: randomUUID(),
          })
        }
      }

      const manifest = manifestSchema.parse({
        version: 1,
        cases: [
          ...current.values(),
          ...newRows,
        ],
      })
      const contents = stringify(manifest)
      if (Buffer.byteLength(contents) > MAX_BODY)
        throw new CaseConflict('The complete YAML file exceeds the size limit.')
      await writeFile(temp, contents, { flag: 'wx', mode: 0o600 })
      if ((await this.read()).token !== edit.token)
        throw new CaseConflict('The YAML changed while saving. Reload the checklist before saving.')
      await rename(temp, join(this.root, MANIFEST))
    }
    finally {
      await rm(temp, { force: true })
    }
  }

  async sourceOf(row: SavedCase): Promise<string | null> {
    if (!row.binding)
      return null
    const file = await fingerprint(this.root, row.binding.file)
    if (!file)
      return null
    const config = this.config
      ? relative(this.root, this.config)
      : undefined
    const configPaths = config
      ? [config]
      : ['vitest.config', 'vite.config'].flatMap(name => ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map(ext => `${name}.${ext}`))
    const paths = [row.module, ...configPaths].filter(path => path !== undefined)
    const extras = await Promise.all(paths.map(path => fingerprint(this.root, path)))
    if (extras.includes(null))
      return null
    return sha(JSON.stringify([file, ...extras]))
  }

  async #attempts(): Promise<{ attempts: Map<string, RunResult[]>, latest?: BatchView['latestRun'] }> {
    const directory = await this.#directory()
    const names = (await readdir(directory)).filter(name => /^[a-f0-9-]{36}\.json$/.test(name))
    const runs: BatchRun[] = []
    for (const name of names) {
      const run = batchRun.safeParse(JSON.parse((await fileBytes(join(directory, name), 4 * MAX_BODY)).toString()))
      if (run.success)
        runs.push(run.data)
    }
    runs.sort((a, b) => b.startedAt - a.startedAt || b.id.localeCompare(a.id))
    const attempts = new Map<string, RunResult[]>()
    for (const run of runs) {
      for (const outcome of run.results) {
        const list = attempts.get(outcome.id) ?? []
        list.push({ run, outcome })
        attempts.set(outcome.id, list)
      }
    }
    const recent = runs.find(run => run.executedTests !== undefined)
    const latest = recent?.executedTests === undefined
      ? undefined
      : { id: recent.id, executedTests: recent.executedTests }
    return { attempts, latest }
  }

  async view(): Promise<BatchView> {
    const [{ token, manifest }, { attempts, latest }] = await Promise.all([
      this.read(),
      this.#attempts(),
    ])
    const cases = await Promise.all(manifest.cases.map(async (row) => {
      const previous = attempts.get(row.id) ?? []
      const current = resultRow(row, previous, previous.length
        ? await this.sourceOf(row)
        : null)
      return {
        ...current,
        recommendation: recommendationFor(current),
      }
    }))
    const summary: BatchView['summary'] = {}
    for (const row of cases)
      summary[row.status] = (summary[row.status] ?? 0) + 1
    return {
      manifest: MANIFEST,
      token,
      cases,
      summary,
      assessment: assess(cases),
      latestRun: latest,
    }
  }

  async record(run: BatchRun, reportDirectory?: string): Promise<boolean> {
    const directory = await this.#directory()
    const report = await this.#saveReport(directory, run.id, reportDirectory).catch(() => false)
    const path = join(directory, `${run.id}.json`)
    const temp = `${path}.tmp`
    try {
      await writeFile(temp, JSON.stringify({ ...run, report }), { flag: 'wx', mode: 0o600 })
      await rename(temp, path)
    }
    finally {
      await rm(temp, { force: true })
    }
    return report
  }

  async #saveReport(directory: string, id: string, reportDirectory?: string): Promise<boolean> {
    if (!reportDirectory)
      return false
    const path = join(reportDirectory, 'index.html')
    const info = await lstat(path).catch(() => undefined)
    if (!info?.isFile())
      return false
    await copyFile(path, join(directory, `${id}.html`))
    return true
  }

  async reportPath(id: string): Promise<string | undefined> {
    const path = join(await this.#directory(), `${id}.html`)
    return (await lstat(path).catch(() => undefined))?.isFile()
      ? path
      : undefined
  }

  async source(id: string, kind: 'test' | 'module'): Promise<Buffer | undefined> {
    const { manifest } = await this.read()
    const row = manifest.cases.find(row => row.id === id)
    const name = kind === 'module'
      ? row?.module
      : row?.binding?.file
    const path = name && requestedFile(this.root, name)
    if (path)
      return fileBytes(path, MAX_BODY)
  }
}
