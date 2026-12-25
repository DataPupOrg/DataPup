import { expect, it } from 'vitest'
import { recentTurns } from './history'

const turn = (question: string, length: number) => ({
  question,
  answer: 'x'.repeat(length),
  sharedRows: false
})

it('drops the oldest turns once a chat is long', () => {
  const turns = [turn('a', 5000), turn('b', 15_000), turn('c', 5000)]
  expect(recentTurns(turns).map(({ question }) => question)).toEqual(['b', 'c'])
})
