import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages'
import { ChatGenerationChunk } from '@langchain/core/outputs'
import { FakeStreamingChatModel } from '@langchain/core/utils/testing'
import type { ChatEvent } from '../../shared/chatEvents'
import type { TakeawayRequest } from '../../shared/takeaway'
import { DatabaseManager } from '../database/manager'
import { SecureStorage } from '../secureStorage'
import { LangChainAgent, stopGeminiRetry } from './langchainAgent'

const model = vi.hoisted(() => ({ create: vi.fn() }))

vi.mock('@langchain/openai', () => ({ ChatOpenAI: model.create }))
vi.mock('../secureStorage', () => ({ SecureStorage: vi.fn() }))

const toolCall = (name: string, args = {}) =>
  new AIMessageChunk({
    content: '',
    tool_call_chunks: [{ name, args: JSON.stringify(args), id: 'c1', index: 0 }]
  })

/** Streams the next scripted reply. A string is an answer, split in two chunks. */
class ScriptedModel extends FakeStreamingChatModel {
  bindTools(tools: any[]) {
    boundTools = tools.map((tool) => tool.name)
    return this
  }

  async *_streamResponseChunks(messages: BaseMessage[]) {
    received.push(messages.map((message) => String(message.content)).join('\n'))
    const reply = replies.length > 1 ? replies.shift()! : replies[0]
    if (reply instanceof Error) throw reply
    const half = typeof reply === 'string' ? Math.ceil(reply.length / 2) : 0
    const chunks =
      typeof reply === 'string'
        ? [reply.slice(0, half), reply.slice(half)].map((content) => new AIMessageChunk(content))
        : [reply]
    for (const message of chunks) {
      yield new ChatGenerationChunk({ message, text: String(message.content) })
    }
  }
}

const orders = {
  name: 'orders',
  columns: [{ name: 'total', type: 'int', isPrimaryKey: false }],
  references: []
}

const database = {
  isConnected: () => true,
  getConnectionInfo: () => ({ type: 'mysql', database: 'shop' }),
  getDatabases: async () => ({ success: true, databases: ['shop', 'archive'] }),
  getSchemaOverview: vi.fn(),
  getTableSchema: vi.fn(),
  queryReadOnly: vi.fn()
}

let agent: LangChainAgent
let events: ChatEvent[]
let boundTools: string[]
/** The next replies of the model. The last one repeats. */
let replies: (string | AIMessageChunk | Error)[]
/** The text of all messages, for each model call. */
let received: string[]

const ask = (options = {}) =>
  agent.processQuery(
    { requestId: 'r1', connectionId: 'c1', query: 'What is in orders?', ...options },
    (event) => events.push(event)
  )

beforeEach(() => {
  events = []
  received = []
  replies = [toolCall('getTableSchema', { table: 'orders' }), 'Two columns.']
  model.create.mockImplementation(function () {
    return new ScriptedModel({ responses: [new AIMessage('')] })
  })
  database.getTableSchema.mockReset().mockResolvedValue({ success: true, schema: [] })
  database.getSchemaOverview.mockReset().mockResolvedValue({ success: true, tables: [orders] })
  database.queryReadOnly.mockReset().mockResolvedValue({ success: true, data: [] })
  agent = new LangChainAgent(
    database as unknown as DatabaseManager,
    { get: () => 'key' } as unknown as SecureStorage
  )
})

describe('processQuery', () => {
  it('reports the tool call and streams the answer', async () => {
    expect(await ask()).toEqual({ success: true, message: 'Two columns.' })
    expect(events).toEqual([
      {
        type: 'toolStart',
        callId: expect.any(String),
        name: 'getTableSchema',
        args: { table: 'orders' }
      },
      { type: 'toolEnd', callId: expect.any(String), success: true },
      { type: 'text', text: 'Two co' },
      { type: 'text', text: 'lumns.' }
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

describe('what the model is told', () => {
  beforeEach(() => {
    replies = ['Hi.']
  })

  it('knows the tables of the connected database without a tool call', async () => {
    await ask()
    expect(database.getSchemaOverview).toHaveBeenCalledWith('c1', 'shop')
    expect(received).toHaveLength(1)
    expect(received[0]).toContain('orders (total int)')
    expect(received[0]).toContain('Other databases: archive.')
  })

  it('answers without the tables when they cannot be read', async () => {
    database.getSchemaOverview.mockResolvedValue({ success: false, message: 'No access' })
    expect(await ask()).toEqual({ success: true, message: 'Hi.' })
    expect(received[0]).toContain('Use the tools.')
  })

  it('remembers the chat and uses the model picked for each question', async () => {
    await ask({ query: 'First question', model: 'gpt-6-luna' })
    await ask({ query: 'Second question', model: 'gpt-6.2-sol' })
    expect(received[1]).toContain('First question\nHi.\nSecond question')
    expect(received[1].match(/orders \(total int\)/g)).toHaveLength(1)
    expect(model.create.mock.calls.slice(-2).map(([options]) => options.model)).toEqual([
      'gpt-6-luna',
      'gpt-6.2-sol'
    ])
  })
})

describe('TrustedRouter', () => {
  it('gets its own key and any model of its list', async () => {
    replies = ['Hi.']
    agent = new LangChainAgent(
      database as unknown as DatabaseManager,
      { get: (name: string) => `saved ${name}` } as unknown as SecureStorage
    )
    await ask({ provider: 'trustedrouter', model: 'some/new-model' })
    expect(model.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        apiKey: 'saved ai-api-key-trustedrouter',
        model: 'some/new-model',
        configuration: {
          baseURL: 'https://api.trustedrouter.com/v1',
          defaultHeaders: { 'X-Title': 'DataPup' }
        }
      })
    )
  })
})

describe('AI API (aiapi.network)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('gets its own key, address and headers, and nothing meant for OpenAI', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'openai-key')
    vi.stubEnv('OPENAI_ORG_ID', 'org-other')
    vi.stubEnv('OPENAI_ORGANIZATION', 'org-other')
    vi.stubEnv('OPENAI_PROJECT_ID', 'proj-other')
    vi.stubEnv('OPENAI_CUSTOM_HEADERS', 'X-Other-Secret: other\nAuthorization: Bearer other')
    const send = vi.fn(async (..._request: Parameters<typeof fetch>) =>
      Response.json({ choices: [{ message: { role: 'assistant', content: 'Hi.' } }] })
    )
    vi.stubGlobal('fetch', send)
    replies = ['Hi.']
    agent = new LangChainAgent(
      database as unknown as DatabaseManager,
      { get: (name: string) => `saved ${name}` } as unknown as SecureStorage
    )
    await ask({ provider: 'aiapi-network' })
    expect(model.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        apiKey: 'saved ai-api-key-aiapi-network',
        model: 'deepseek-v4.1-flash'
      })
    )

    const { ChatOpenAI } =
      await vi.importActual<typeof import('@langchain/openai')>('@langchain/openai')
    await new ChatOpenAI(model.create.mock.lastCall![0]).invoke('Hi')
    const [url, init] = send.mock.lastCall!
    expect(url).toBe('https://api.aiapi.network/v1/chat/completions')
    expect(init?.headers).toEqual({
      Authorization: 'Bearer saved ai-api-key-aiapi-network',
      'Content-Type': 'application/json',
      'X-Title': 'DataPup'
    })
  })
})

describe('tool calls', () => {
  it('reports a tool or an argument that does not exist to the model', async () => {
    replies = [toolCall('dropTable'), toolCall('getTableSchema'), 'Sorry.']
    expect(await ask()).toEqual({ success: true, message: 'Sorry.' })
    expect(received[1]).toContain('There is no tool named dropTable')
    expect(events.filter((event) => event.type === 'toolEnd' && !event.success)).toHaveLength(2)
  })

  it('stops a model that never answers', async () => {
    replies = [toolCall('listTables')]
    expect(await ask()).toMatchObject({ success: false })
    expect(received).toHaveLength(12)
    expect(received[11]).toContain('No lookups left')
  })
})

describe('checking queries', () => {
  const answer = (column: string) => `Here:\n\`\`\`sql\nSELECT ${column} FROM orders\n\`\`\``

  beforeEach(() => {
    database.queryReadOnly.mockImplementation(async (_id: string, sql: string) =>
      sql.includes('price') ? { success: false, error: 'Unknown column price' } : { success: true }
    )
  })

  it('has the model fix a query that the database rejects', async () => {
    replies = [answer('price'), answer('total')]
    expect(await ask()).toEqual({ success: true, message: answer('total') })
    expect(received[1]).toContain('Unknown column price')
    expect(events).toContainEqual(expect.objectContaining({ type: 'toolStart', name: 'fixQuery' }))
    expect(events.at(-1)).toMatchObject({ type: 'toolEnd', success: true })
  })

  it('makes no extra call for a query that works', async () => {
    replies = [answer('total')]
    await ask()
    expect(received).toHaveLength(1)
  })

  it('keeps the first answer when the fix fails', async () => {
    replies = [answer('price'), new Error('429 Too many requests')]
    expect(await ask()).toEqual({ success: true, message: answer('price') })
    expect(events.at(-1)).toMatchObject({ type: 'toolEnd', success: false })
  })

  it('tries only once', async () => {
    replies = [answer('price')]
    await ask()
    expect(received).toHaveLength(2)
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
    expect(received.at(-1)).toContain('Norway')
    await ask({ sessionId: 's1', shareRows: false })
    expect(received.at(-1)).not.toContain('Norway')
  })
})

describe('stopGeminiRetry', () => {
  it.each([
    [{ message: 'Request aborted when fetching https://example.com' }],
    [{ message: 'Too Many Requests', status: 429 }]
  ])('gives up after %o', (error) => {
    expect(() => stopGeminiRetry(error)).toThrow()
  })

  it.each([[{ message: 'High demand', status: 503 }], [{ message: 'fetch failed' }]])(
    'allows another try after %o',
    (error) => {
      expect(() => stopGeminiRetry(error)).not.toThrow()
    }
  )
})
