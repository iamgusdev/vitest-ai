import { realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export function workspaceRelative(root: string, path: string): string | undefined {
  const value = relative(root, path)
  const components = value.split(sep)
  if (isAbsolute(value) || components.includes('..') || components.includes('.git') || components.includes('node_modules'))
    return undefined

  return components.join('/')
}

export function workspaceFile(root: string, path: string): string | undefined {
  if (workspaceRelative(root, path) === undefined)
    return undefined

  try {
    const actualPath = realpathSync(path)
    if (workspaceRelative(root, actualPath) !== undefined && statSync(actualPath).isFile())
      return actualPath
  }
  catch {}
}

export function requestedFile(root: string, path: string): string | undefined {
  if (isAbsolute(path) || path.split('/').includes('..'))
    return undefined

  return workspaceFile(root, resolve(root, path))
}

export function instructionFiles(root: string, source: string): string[] {
  const files: string[] = []
  let directory = dirname(source)

  while (true) {
    for (const name of ['AGENTS.md', 'CLAUDE.md']) {
      const file = workspaceFile(root, join(directory, name))
      if (file)
        files.push(relative(root, file))
    }

    if (directory === root)
      return files.reverse()

    directory = dirname(directory)
  }
}
