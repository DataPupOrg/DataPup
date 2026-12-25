import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages'

export interface HistoryTurn {
  question: string
  answer: string
  /** Whether the model could read rows, so the answer may contain some. */
  sharedRows: boolean
}

/** About 6,000 tokens. */
const MAX_LENGTH = 24_000

/** The latest turns that fit, oldest first. */
export function recentTurns(turns: HistoryTurn[]): HistoryTurn[] {
  let length = 0
  let start = turns.length
  while (start > 0) {
    const { question, answer } = turns[start - 1]
    length += question.length + answer.length
    if (length > MAX_LENGTH) break
    start -= 1
  }
  return turns.slice(start)
}

export const toMessages = (turns: HistoryTurn[]): BaseMessage[] =>
  turns.flatMap(({ question, answer }) => [new HumanMessage(question), new AIMessage(answer)])
