// @env node
import type { CliOptions, Reporter, Vitest, VitestOptions } from 'vitest/node'
import type { Problem, WorkerInput, Workspace } from './types'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { peerDependencies } from '../../package.json'
import { workspaceFile } from '../workspace'

export class OperationError extends Error {
  constructor(readonly status: Problem['status'], message: string) {
    super(message)
  }
}

type NativeVitest = typeof import('vitest/node')
const configNames = ['vitest.config', 'vite.config']
const configExtensions = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs']

function checkedConfig({ root, config }: Workspace): string | undefined {
  const conventionalConfigs = configNames.flatMap(name => configExtensions.map(ext => join(root, `${name}.${ext}`)))
  const selected = config ?? conventionalConfigs.find(path => existsSync(path))
  if (selected && !workspaceFile(root, selected))
    throw new OperationError('invalid_input', 'The Vitest configuration file must resolve inside the workspace.')

  return selected
}

function resolveDependency(root: string, name: string): string | undefined {
  try {
    return createRequire(join(root, 'package.json')).resolve(name)
  }
  catch {}
}

function installedOnly(workspace: string): NonNullable<VitestOptions['packageInstaller']> {
  return {
    isPackageExists(name, options) {
      return (options?.paths ?? [workspace]).some(path => resolveDependency(path, name))
    },
    async ensureInstalled(name, root, version) {
      if (resolveDependency(root, name))
        return true

      const dependency = version
        ? `${name}@${version}`
        : name
      throw new Error(`Install ${dependency} in this workspace and retry.`)
    },
  }
}

export async function loadVitest(root: string): Promise<NativeVitest> {
  const entry = resolveDependency(root, 'vitest/node')
  const { vitest: vitestVersion, vite: viteVersion } = peerDependencies
  if (!entry)
    throw new OperationError('missing_vitest', `Install vitest@${vitestVersion} in this workspace.`)

  const native: NativeVitest = await import(pathToFileURL(entry).href)
  if (native.version !== vitestVersion || native.viteVersion !== viteVersion)
    throw new OperationError('unsupported_version', `Install vitest@${vitestVersion} and vite@${viteVersion}. The workspace resolved Vitest ${native.version} and Vite ${native.viteVersion}.`)

  return native
}

export async function openVitest(native: NativeVitest, request: WorkerInput, pattern?: RegExp, progressReporter?: Reporter): Promise<Vitest> {
  const { root } = request.workspace
  const config = checkedConfig(request.workspace)
  const reportDirectory = request.kind === 'run' || request.kind === 'batch'
    ? request.reportDirectory
    : undefined
  const reporters: CliOptions['reporters'] = reportDirectory
    ? [
        [
          'html',
          { outputDir: reportDirectory, singleFile: true },
        ],
      ]
    : [{}]
  if (progressReporter)
    reporters.push(progressReporter)

  process.env.VITEST = 'true'
  process.env.TEST = 'true'
  process.env.NODE_ENV ??= 'test'

  return native.createVitest({
    config: config ?? false,
    project: request.kind === 'batch'
      ? undefined
      : request.input.project,
    run: true,
    watch: false,
    ui: false,
    api: false,
    open: false,
    update: false,
    testNamePattern: pattern,
    includeTaskLocation: true,
  }, {
    server: { host: '127.0.0.1', open: false },
    plugins: [
      {
        name: 'vitest-ai:mcp-reporters',
        enforce: 'post',
        config: {
          order: 'post',
          handler(config) {
            (config.test ??= {}).reporters = reporters
          },
        },
      },
    ],
  }, {
    packageInstaller: installedOnly(root),
  })
}
