import type { CallToolResult } from '@modelcontextprotocol/server'
import type { WorkerOutput } from '../vitest/types'

export function toolResult(outcome: WorkerOutput): CallToolResult {
  const result = outcome.ok ? outcome.result : outcome.error
  return {
    isError: !outcome.ok,
    content: [
      {
        type: 'text',
        text: JSON.stringify(result),
      },
    ],
    structuredContent: result,
  }
}
