import type { CaseFields } from './types'
import { caseFields, MAX_CASES } from './schemas'

const bullet = /^\s*(?:[-*+•]\s+|\d{1,3}(?:[、)）]|\.(?!\d))\s*|[（(]\d{1,3}[）)]\s*)/
const expectedLine = /^(?:预期(?:结果)?|期望(?:结果)?|expected(?: result)?)\s*[:：](.*)$/i
const scenarioPrefix = /^(?:场景|步骤|scenario)\s*[:：]\s*/i
const separator = /\s+(?:预期(?:结果)?|期望(?:结果)?|expected(?: result)?)\s*[:：]\s*|\s*(?:=>|→)\s*|\s+\|\s+/i

function parseLine(line: string): CaseFields {
  const original = line.replace(bullet, '').trim()
  const body = original.replace(scenarioPrefix, '')
  const split = separator.exec(body)
  const scenario = split
    ? body.slice(0, split.index).trim()
    : body
  return scenario && split
    ? {
        scenario,
        expected: body.slice(split.index + split[0].length).trim(),
      }
    : { scenario: scenario || original || line, expected: '' }
}

export function previewCases(text: string): CaseFields[] {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const hasBullets = lines.some(line => bullet.test(line))
  const rows: CaseFields[] = []

  for (const line of lines) {
    const last = rows.at(-1)
    const expected = expectedLine.exec(line)
    if (last && expected) {
      last.expected = [
        last.expected,
        expected[1]?.trim(),
      ].filter(Boolean).join('\n')
      continue
    }

    if (last && hasBullets && !bullet.test(line) && !scenarioPrefix.test(line)) {
      if (last.expected)
        last.expected += `\n${line}`
      else
        last.scenario += `\n${line}`
      continue
    }

    rows.push(parseLine(line))
  }

  return caseFields.array().min(1).max(MAX_CASES).parse(rows)
}
