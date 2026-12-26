import { describe, expect, it } from 'vitest'
import { describeActivity, describeError, describeStep } from './describe'
import type { ChatTurn, ToolStep } from './turns'

const step = (name: string, status: ToolStep['status'], args = {}): ToolStep => ({
  callId: name,
  name,
  args,
  status
})

describe('describeStep', () => {
  it('names the table and follows the status', () => {
    expect(describeStep(step('getTableSchema', 'running', { table: 'orders' }))).toBe(
      'Reading the columns of orders'
    )
    expect(describeStep(step('getTableSchema', 'done', { table: 'orders' }))).toBe(
      'Read the columns of orders'
    )
  })

  it('falls back to the tool name', () => {
    expect(describeStep(step('newTool', 'done'))).toBe('newTool')
  })
})

describe('describeActivity', () => {
  const activity = (turn: Partial<ChatTurn>) =>
    describeActivity({ steps: [], text: '', ...turn } as ChatTurn)

  it('shows the running step before anything else', () => {
    expect(activity({})).toBe('Thinking')
    expect(activity({ steps: [step('listTables', 'running')] })).toBe('Looking up the tables')
    expect(activity({ steps: [step('listTables', 'done')], text: 'You' })).toBe('Writing')
  })
})

describe('describeError', () => {
  it.each([
    ['401 Incorrect API key provided', "OpenAI didn't accept the API key", true],
    ['No API key found for openai', "OpenAI didn't accept the API key", true],
    ['429 You exceeded your current quota', 'OpenAI is limiting requests', false],
    [
      '[404 Not Found] This model is no longer available.',
      'OpenAI no longer offers this model',
      false
    ],
    ['[503 Service Unavailable] High demand', 'OpenAI is busy right now', false],
    ['The model sent nothing for 90 seconds', 'OpenAI took too long to answer', false],
    ['Connection error.', "I couldn't reach OpenAI", false]
  ])('explains "%s"', (message, title, needsKey) => {
    expect(describeError(message, 'OpenAI')).toMatchObject({ title, needsKey })
  })

  it('says how long to wait when the provider does', () => {
    const message = '429 Quota exceeded. Please retry in 36.2s.'
    expect(describeError(message, 'Gemini').detail).toContain('Try again in 37 seconds.')
  })

  it('tells a daily limit from a short one', () => {
    const message =
      '[429 Too Many Requests] You exceeded your current quota. Please retry in 24840.5s. ' +
      '[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]'
    const { title, detail } = describeError(message, 'Gemini')
    expect(title).toBe('The daily limit for this Gemini model is used up')
    expect(detail).toContain('Choose another model')
  })

  it('shows any other message as it is', () => {
    expect(describeError('Model not found', 'OpenAI').detail).toBe('Model not found')
  })
})
