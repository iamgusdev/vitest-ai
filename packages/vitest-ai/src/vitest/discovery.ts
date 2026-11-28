import type { TestSpecification, Vitest } from 'vitest/node'
import type { FileMatch, ProjectContext } from './types'
import { basename, dirname, isAbsolute, relative } from 'node:path'
import { workspaceFile, workspaceRelative } from '../workspace'

export async function findSpecifications(vitest: Vitest, root: string, selected?: Set<string>): Promise<TestSpecification[]> {
  const specifications = await vitest.getRelevantTestSpecifications()
  return specifications.filter(({ moduleId }) => {
    if (!isAbsolute(moduleId))
      return false

    const path = workspaceFile(root, moduleId)
    return path !== undefined && (!selected || selected.has(path))
  })
}

export function listMatches(root: string, specifications: TestSpecification[]): FileMatch[] {
  return specifications.map(specification => ({
    file: relative(root, specification.moduleId),
    project: specification.project.name,
  })).sort((a, b) => a.file.localeCompare(b.file) || a.project.localeCompare(b.project))
}

export function describeProjects(vitest: Vitest, root: string): ProjectContext[] {
  const paths = (files: readonly string[]): string[] => Array.from(new Set(files.flatMap((path) => {
    const file = workspaceFile(root, path)
    return file
      ? [
          relative(root, file),
        ]
      : []
  }))).slice(0, 30)

  return vitest.projects.slice(0, 30).map((project) => {
    const config = project.config
    const projectRoot = workspaceRelative(root, config.root)
    return {
      name: project.name,
      root: projectRoot === ''
        ? '.'
        : projectRoot,
      configFiles: paths([
        ...(project.vite.config.configFile
          ? [project.vite.config.configFile]
          : []),
        ...project.vite.config.configFileDependencies,
      ]),
      setupFiles: paths(config.setupFiles),
      globalSetup: paths([config.globalSetup].flat()),
      environment: config.environment,
      globals: config.globals,
      browser: config.browser.enabled,
    }
  })
}

export function nearbyTests(source: string, matches: FileMatch[]): FileMatch[] {
  const directory = dirname(source)
  const stem = basename(source).replace(/\.[^.]+$/, '')
  const score = (file: string): number => {
    const commonParts = dirname(file).split('/')
    const sourceParts = directory.split('/')
    const firstDifferent = sourceParts.findIndex((part, index) => part !== commonParts[index])
    const shared = firstDifferent < 0
      ? sourceParts.length
      : firstDifferent
    const sameStem = basename(file).startsWith(`${stem}.`)
    return shared * 2 + (sameStem ? 100 : 0)
  }

  return matches.filter(match => match.file !== source)
    .sort((a, b) => score(b.file) - score(a.file))
    .slice(0, 10)
}
