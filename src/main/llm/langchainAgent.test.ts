import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk } from '@langchain/core/outputs'
import { FakeStreamingChatModel } from '@langchain/core/utils/testing'
import type { ChatEvent } from '../../shared/chatEvents'
import type { TakeawayRequest } from '../../shared/takeaway'
import { DatabaseManager } from '../database/manager'
import { SecureStorage } from '../secureStorage'
import { LangChainAgent } from './langchainAgent'

const model = vi.hoisted(() => ({ create: vi.fn() }))

vi.mock('@langchain/openai', () => ({ ChatOpenAI: model.create }))
vi.mock('../secureStorage', () => ({ SecureStorage: vi.fn() }))

/** Calls the schema tool first, then streams a short answer. */
class ScriptedModel extends FakeStreamingChatModel {
  bindTools(tools: any[]) {
    boundTools = tools.map((tool) => tool.name)
    return this
  }

  async *_streamResponseChunks(messages: BaseMessage[], _options: any, runManager?: any) {
    received = messages.map((message) => String(message.content)).join('\n')
    const answered = messages.some((message) => message.getType() === 'tool')
    const chunks = answered
      ? ['It has ', 'two columns.'].map((content) => new AIMessageChunk(content))
      : [
          new AIMessageChunk({
            content: '',
            tool_call_chunks: [
              { name: 'getTableSchema', args: '{"table":"orders"}', id: 'c1', index: 0 }
            ]
          })
        ]
    for (const message of chunks) {
      const text = String(message.content)
      yield new ChatGenerationChunk({ message, text })
      await runManager?.handleLLMNewToken(text)
    }
  }
}

const database = {
  isConnected: () => true,
  getConnectionInfo: () => ({ type: 'postgresql' }),
  getDatabases: async () => ({ success: true, databases: ['shop'] }),
  getTableSchema: vi.fn()
}

let agent: LangChainAgent
let events: ChatEvent[]
let boundTools: string[]
let received: string

const ask = (options = {}) =>
  agent.processQuery(
    { requestId: 'r1', connectionId: 'c1', query: 'What is in orders?', ...options },
    (event) => events.push(event)
  )

beforeEach(() => {
  events = []
  model.create.mockImplementation(function () {
    return new ScriptedModel({ responses: [new AIMessage('')] })
  })
  database.getTableSchema.mockReset().mockResolvedValue({ success: true, schema: [] })
  agent = new LangChainAgent(
    database as unknown as DatabaseManager,
    { get: () => 'key' } as unknown as SecureStorage
  )
})

describe('processQuery', () => {
  it('reports the tool call and streams the answer', async () => {
    expect(await ask()).toEqual({ success: true, message: 'It has two columns.' })
    expect(events).toEqual([
      {
        type: 'toolStart',
        callId: expect.any(String),
        name: 'getTableSchema',
        args: { table: 'orders' }
      },
      { type: 'toolEnd', callId: expect.any(String), success: true },
      { type: 'text', text: 'It has ' },
      { type: 'text', text: 'two columns.' }
    ])
  })

  it('reports a lookup that did not succeed', async () => {
    database.getTableSchema.mockResolvedValue({ success: false, message: 'No such table' })
    await ask()
    expect(events[1]).toMatchObject({ type: 'toolEnd', success: false })
  })

  it('stops at once, even while a tool is still busy', async () => {
    database.getTableSchema.mockReturnValue(new Promise(() => {}))
    const answer = ask()
    await vi.waitFor(() => expect(events).toHaveLength(1))

    expect(agent.cancel('r1')).toBe(true)
    expect(await answer).toEqual({ success: false, cancelled: true })
    expect(agent.cancel('r1')).toBe(false)
  })

  it('returns the reason when the model fails', async () => {
    model.create.mockImplementation(function () {
      throw new Error('401 Incorrect API key')
    })
    expect(await ask()).toEqual({ success: false, error: '401 Incorrect API key' })
  })
})

describe('row sharing', () => {
  const result: TakeawayRequest = {
    requestId: 'r2',
    sessionId: 's1',
    provider: 'openai',
    model: 'm',
    question: 'Top country?',
    sql: 'SELECT 1',
    rows: [{ country: 'Norway' }],
    rowCount: 1
  }

  beforeEach(() => {
    model.create.mockImplementation(function () {
      const scripted = new ScriptedModel({ responses: [new AIMessage('')] })
      scripted.invoke = vi.fn().mockResolvedValue(new AIMessage('Norway.\nNext: By month?'))
      return scripted
    })
  })

  it('only offers the sample rows tool when rows are shared', async () => {
    await ask()
    expect(boundTools).not.toContain('getSampleRows')
    await ask({ shareRows: true })
    expect(boundTools).toContain('getSampleRows')
  })

  it('remembers an explained result until sharing is turned off', async () => {
    await ask({ sessionId: 's1', shareRows: true })
    expect(await agent.explainResult(result)).toEqual({
      success: true,
      text: 'Norway.',
      followUps: ['By month?']
    })

    await ask({ sessionId: 's1', shareRows: true })
    expect(received).toContain('Norway')
    await ask({ sessionId: 's1', shareRows: false })
    expect(received).not.toContain('Norway')
  })
})
