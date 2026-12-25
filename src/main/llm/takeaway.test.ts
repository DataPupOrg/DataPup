import { expect, it } from 'vitest'
import { describeResult, parseTakeaway } from './takeaway'

const request = {
  requestId: 'r1',
  sessionId: 's1',
  provider: 'openai' as const,
  model: 'm',
  question: 'How many?',
  sql: 'SELECT 1'
}

it('sends only the first rows, with long values cut', () => {
  const rows = Array.from({ length: 50 }, (_, id) => ({ id, total: 5n, note: 'x'.repeat(500) }))
  const lines = describeResult({ ...request, rows, rowCount: 50 }).split('\n')

  const sent = lines.filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
  expect(sent).toHaveLength(20)
  expect(sent[0]).toEqual({ id: 0, total: '5', note: `${'x'.repeat(200)}...` })
  expect(lines).toContain('Result: 50 rows, first 20 below.')
})

it('separates the takeaway from the follow-up questions', () => {
  expect(parseTakeaway('Norway leads.\n\nNext: By month?\nNext: By product?\nNext: More?')).toEqual(
    {
      text: 'Norway leads.',
      followUps: ['By month?', 'By product?']
    }
  )
})

it('limits how much of a wide result is sent', () => {
  const wide = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`c${i}`, 'x'.repeat(200)]))
  const text = describeResult({ ...request, rows: Array(20).fill(wide), rowCount: 20 })
  expect(text).toContain('first 1 below')
})
