import { describe, expect, it } from 'vitest'
import { turnsReducer, type ChatTurn, type TurnAction } from './turns'

const ask: TurnAction = { type: 'ask', id: 't1', question: 'Hi', prompt: 'Hi', startedAt: 0 }
const toolStart = (callId: string): TurnAction => ({
  type: 'event',
  event: { requestId: 't1', type: 'toolStart', callId, name: 'getTableSchema', args: {} }
})
const toolEnd = (callId: string, success = true): TurnAction => ({
  type: 'event',
  event: { requestId: 't1', type: 'toolEnd', callId, success }
})
const text = (value: string, requestId = 't1'): TurnAction => ({
  type: 'event',
  event: { requestId, type: 'text', text: value }
})
const run = (...actions: TurnAction[]) => actions.reduce(turnsReducer, [] as ChatTurn[])

describe('turnsReducer', () => {
  it('tracks two running calls of the same tool separately', () => {
    const [turn] = run(ask, toolStart('a'), toolStart('b'), toolEnd('b', false))
    expect(turn.steps.map((step) => step.status)).toEqual(['running', 'failed'])
  })

  it('drops text written before a tool call and keeps the answer', () => {
    const [turn] = run(
      ask,
      text('Let me look.'),
      toolStart('a'),
      toolEnd('a'),
      text('Do'),
      text('ne')
    )
    expect(turn.text).toBe('Done')
  })

  it('leaves no step running once the turn is over', () => {
    const [done] = run(ask, toolStart('a'), { type: 'finish', id: 't1', text: 'Done' })
    expect(done).toMatchObject({ status: 'done', text: 'Done', steps: [{ status: 'done' }] })

    const [failed] = run(ask, toolStart('a'), { type: 'fail', id: 't1', error: 'No' })
    expect(failed).toMatchObject({ status: 'failed', error: 'No', steps: [{ status: 'failed' }] })
  })

  it('ignores everything that arrives after a stop', () => {
    const [turn] = run(ask, text('Half'), { type: 'stop', id: 't1' }, text(' more'), {
      type: 'finish',
      id: 't1',
      text: 'Whole'
    })
    expect(turn).toMatchObject({ status: 'stopped', text: 'Half' })
  })

  it('ignores answers to a chat that was cleared', () => {
    expect(run(ask, { type: 'clear' }, text('Late'))).toEqual([])
  })
})
