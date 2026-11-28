import { describe, expect, it } from 'vitest'
import { workspaceRelative } from '../src/workspace'

describe('workspace-relative paths', () => {
  it('accepts paths in the chosen root and exposes forward-slash paths', () => {
    expect(workspaceRelative('/workspace', '/workspace/src/file.ts')).toBe('src/file.ts')
  })

  it.each([
    '/workspace-other/file.ts',
    '/root/file.ts',
    '/workspace/.git/config',
    '/workspace/pkg/node_modules/dependency/file.js',
  ])('rejects paths outside the workspace file boundary (%s)', (path) => {
    expect(workspaceRelative('/workspace', path)).toBeUndefined()
  })
})
