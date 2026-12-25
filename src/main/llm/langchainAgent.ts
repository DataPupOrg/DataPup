import { ChatOpenAI } from '@langchain/openai'
import { ChatAnthropic } from '@langchain/anthropic'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import { DynamicStructuredTool } from '@langchain/core/tools'
import { AgentExecutor, createToolCallingAgent } from '@langchain/classic/agents'
import { ChatPromptTemplate, MessagesPlaceholder } from '@langchain/core/prompts'
import { BufferMemory } from '@langchain/classic/memory'
import { z } from 'zod'
import { DatabaseManager } from '../database/manager'
import { SecureStorage } from '../secureStorage'
import { AITools } from './tools'
import { createChatCallbacks } from './chatCallbacks'
import { logger } from '../utils/logger'
import { resolveModel, type AIProvider } from '../../renderer/lib/chat/models'
import type { ChatEvent } from '../../shared/chatEvents'
import type { TakeawayRequest, TakeawayResponse } from '../../shared/takeaway'
import { TAKEAWAY_PROMPT, describeResult, parseTakeaway } from './takeaway'

interface AgentRequest {
  requestId: string
  connectionId: string
  query: string
  database?: string
  provider?: AIProvider
  model?: string
  sessionId?: string // For maintaining conversation context
  /** Lets the model read rows. Without it, the model only sees names and types. */
  shareRows?: boolean
}

interface AgentResponse {
  success: boolean
  message?: string
  error?: string
  cancelled?: boolean
}

interface AgentState {
  currentDatabase?: string
  availableDatabases?: string[]
  exploredTables: Set<string>
  toolResultsCache: Map<string, any>
}

interface AgentSession {
  sharesRows: boolean
  agent: AgentExecutor
  memory: BufferMemory
  state: AgentState
}

/** Rejects as soon as the signal aborts, even while a tool is still busy. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const aborted = new Promise<never>((_, reject) => {
    const fail = () => reject(new Error('Cancelled'))
    if (signal.aborted) fail()
    signal.addEventListener('abort', fail, { once: true })
  })
  return Promise.race([work, aborted])
}

const SYSTEM_PROMPT = `You are Biscuit, the assistant inside DataPup, a database client. You help people explore and query their database.

How you talk:
- Plain, short and friendly. Lead with the answer. No puns and no dog jokes.
- Say "I" for yourself. Own your mistakes in one sentence, then fix them.

How you work:
1. Use the tools to look up tables and columns. Never guess a table or column name.
2. Reuse what you already learned in this conversation instead of calling a tool again.
3. If a table is not in the current database, look in the others.
4. Put SQL in a \`\`\`sql block, one complete query per block.
5. You cannot run queries. The person runs them with the Run button, so never say that a query ran or what it returned unless its result is in this conversation.
6. Before a query that changes or deletes data, say plainly what it will change.`

const NO_ROWS_PROMPT = `

Row sharing is off, so you see table and column names but no values. When you need to know what the values look like, say so and mention the switch under the message box.`

const systemPrompt = (shareRows: boolean) =>
  shareRows ? SYSTEM_PROMPT : SYSTEM_PROMPT + NO_ROWS_PROMPT

/** The text of a model reply, which is a string or a list of content parts. */
function replyText(content: unknown): string {
  if (typeof content === 'string') return content
  const parts = Array.isArray(content) ? content : [content]
  return parts
    .filter((part) => typeof part?.text === 'string')
    .map((part) => part.text)
    .join('\n')
}

export class LangChainAgent {
  private databaseManager: DatabaseManager
  private secureStorage: SecureStorage
  private aiTools: AITools
  private sessions: Map<string, AgentSession> = new Map()
  private running: Map<string, AbortController> = new Map()

  constructor(databaseManager: DatabaseManager, secureStorage: SecureStorage) {
    this.databaseManager = databaseManager
    this.secureStorage = secureStorage
    this.aiTools = new AITools(databaseManager)
  }

  private async getModel(provider: AIProvider = 'openai', wantedModel?: string) {
    const apiKey = await this.secureStorage.get(`ai-api-key-${provider}`)
    if (!apiKey) {
      throw new Error(`No API key found for ${provider}`)
    }

    // Current models reject or ignore a temperature, so none is set
    const model = resolveModel(provider, wantedModel)

    switch (provider) {
      case 'openai':
        return new ChatOpenAI({
          apiKey,
          model,
          // Chat Completions only allows tools with reasoning turned off
          useResponsesApi: true,
          // Keeps OpenAI from storing responses, so reasoning has to be sent back with each step
          zdrEnabled: true,
          modelKwargs: { include: ['reasoning.encrypted_content'] }
        })
      case 'openrouter':
        return new ChatOpenAI({
          apiKey,
          model,
          configuration: {
            baseURL: 'https://openrouter.ai/api/v1',
            defaultHeaders: {
              'X-Title': 'DataPup'
            }
          } as any
        })
      case 'claude':
        return new ChatAnthropic({
          apiKey,
          model,
          // Thinking counts towards the limit
          maxTokens: 16000
        })
      case 'gemini':
        return new ChatGoogleGenerativeAI({ apiKey, model })
      default:
        throw new Error(`Unsupported provider: ${provider}`)
    }
  }

  private createTools(connectionId: string, state: AgentState, shareRows: boolean) {
    const tools = [
      new DynamicStructuredTool({
        name: 'listDatabases',
        description: 'Get all available databases',
        schema: z.object({}),
        func: async () => {
          const cacheKey = 'listDatabases'

          // Check cache first
          if (state.toolResultsCache.has(cacheKey)) {
            logger.debug('Using cached result for listDatabases')
            return JSON.stringify(state.toolResultsCache.get(cacheKey))
          }

          const result = await this.aiTools.listDatabases(connectionId)

          // Cache the result
          if (result.success && result.databases) {
            state.toolResultsCache.set(cacheKey, result)
            state.availableDatabases = result.databases
          }

          return JSON.stringify(result)
        }
      }),
      new DynamicStructuredTool({
        name: 'listTables',
        description: 'Get all tables in a database',
        schema: z.object({
          database: z.string().optional().describe('Database name (optional)')
        }),
        func: async ({ database: db }) => {
          const targetDb = db || state.currentDatabase
          const cacheKey = `listTables:${targetDb || 'default'}`

          // Check cache first
          if (state.toolResultsCache.has(cacheKey)) {
            logger.debug(`Using cached result for listTables in ${targetDb}`)
            return JSON.stringify(state.toolResultsCache.get(cacheKey))
          }

          const result = await this.aiTools.listTables(connectionId, targetDb)

          // Cache the result and track explored tables
          if (result.success && result.tables) {
            state.toolResultsCache.set(cacheKey, result)
            result.tables.forEach((table) => state.exploredTables.add(table))
          }

          return JSON.stringify(result)
        }
      }),
      new DynamicStructuredTool({
        name: 'getTableSchema',
        description: 'Get schema of a specific table',
        schema: z.object({
          table: z.string().describe('Table name'),
          database: z.string().optional().describe('Database name (optional)')
        }),
        func: async ({ table, database: db }) => {
          const result = await this.aiTools.getTableSchema(
            connectionId,
            table,
            db || state.currentDatabase
          )
          return JSON.stringify(result)
        }
      }),
      new DynamicStructuredTool({
        name: 'getSampleRows',
        description: 'Get sample data from a table',
        schema: z.object({
          table: z.string().describe('Table name'),
          database: z.string().optional().describe('Database name'),
          limit: z.number().optional().default(5).describe('Number of rows to return')
        }),
        func: async ({ table, database: db, limit }) => {
          const result = await this.aiTools.getSampleRows(
            connectionId,
            db || state.currentDatabase,
            table,
            limit
          )
          return JSON.stringify(result)
        }
      }),
      new DynamicStructuredTool({
        name: 'searchTables',
        description: 'Search for tables by name pattern',
        schema: z.object({
          pattern: z.string().describe('Search pattern'),
          database: z.string().optional().describe('Database name (optional)')
        }),
        func: async ({ pattern, database: db }) => {
          const result = await this.aiTools.searchTables(
            connectionId,
            pattern,
            db || state.currentDatabase
          )
          return JSON.stringify(result)
        }
      }),
      new DynamicStructuredTool({
        name: 'searchColumns',
        description: 'Search for columns by name pattern',
        schema: z.object({
          pattern: z.string().describe('Search pattern'),
          database: z.string().optional().describe('Database name (optional)')
        }),
        func: async ({ pattern, database: db }) => {
          const result = await this.aiTools.searchColumns(
            connectionId,
            pattern,
            db || state.currentDatabase
          )
          return JSON.stringify(result)
        }
      }),
      new DynamicStructuredTool({
        name: 'analyzeQueryPerformance',
        description:
          'Analyze SQL query performance using EXPLAIN ANALYZE and provide optimization suggestions',
        schema: z.object({
          sql: z.string().describe('SQL query to analyze for performance'),
          database: z.string().optional().describe('Database name (optional)')
        }),
        func: async ({ sql, database: db }) => {
          const targetDb = db || state.currentDatabase

          const result = await this.aiTools.analyzeQueryPerformance(connectionId, sql, targetDb)

          return JSON.stringify(result)
        }
      })
    ]

    return shareRows ? tools : tools.filter((tool) => tool.name !== 'getSampleRows')
  }

  /** Builds the agent. Memory and state carry over from an earlier session when given. */
  private async createSession(
    { connectionId, database, provider, model, shareRows = false }: AgentRequest,
    earlier?: AgentSession
  ): Promise<AgentSession> {
    const state: AgentState = earlier?.state ?? {
      currentDatabase: database,
      availableDatabases: [],
      exploredTables: new Set(),
      toolResultsCache: new Map()
    }
    const memory =
      earlier?.memory ??
      new BufferMemory({
        memoryKey: 'chat_history',
        inputKey: 'input',
        outputKey: 'output',
        returnMessages: true,
        aiPrefix: 'Assistant',
        humanPrefix: 'Human'
      })
    const tools = this.createTools(connectionId, state, shareRows)

    const prompt = ChatPromptTemplate.fromMessages([
      ['system', systemPrompt(shareRows)],
      new MessagesPlaceholder('chat_history'),
      ['human', '{input}'],
      ['placeholder', '{agent_scratchpad}']
    ])

    const agent = new AgentExecutor({
      agent: createToolCallingAgent({ llm: await this.getModel(provider, model), tools, prompt }),
      tools,
      memory,
      maxIterations: 15,
      handleParsingErrors: true
    })
    return { agent, memory, state, sharesRows: shareRows }
  }

  cancel(requestId: string): boolean {
    const controller = this.running.get(requestId)
    controller?.abort()
    return Boolean(controller)
  }

  async processQuery(
    request: AgentRequest,
    onEvent: (event: ChatEvent) => void
  ): Promise<AgentResponse> {
    const controller = new AbortController()
    const { signal } = controller
    this.running.set(request.requestId, controller)

    const emit = (event: ChatEvent) => {
      if (!signal.aborted) onEvent(event)
    }

    try {
      const {
        connectionId,
        query,
        database,
        provider = 'openai',
        sessionId,
        model,
        shareRows = false
      } = request

      // Check if connection is active
      if (!this.databaseManager.isConnected(connectionId)) {
        return {
          success: false,
          error: 'Database connection is not active. Please reconnect and try again.'
        }
      }

      const sessionKey = sessionId || `${provider}-${connectionId}-default`
      let session = this.sessions.get(sessionKey)

      // Rows the model has seen stay in its memory, so forget them when sharing is turned off
      if (session?.sharesRows && !shareRows) session = undefined
      const isNewSession = !session

      if (!session || session.sharesRows !== shareRows) {
        session = await this.createSession(request, session)
        this.sessions.set(sessionKey, session)
      }

      if (isNewSession) {
        // Auto-discover available databases when session starts
        try {
          const databasesResult = await this.aiTools.listDatabases(connectionId)

          if (databasesResult.success && databasesResult.databases) {
            session.state.availableDatabases = databasesResult.databases
            session.state.toolResultsCache.set('listDatabases', databasesResult)
          }
        } catch (error) {
          // If auto-discovery fails, continue without it
          console.warn('Failed to auto-discover databases:', error)
        }
      }

      // Update state with current context
      if (database) {
        session.state.currentDatabase = database
      }

      // Build context-aware input
      const contextInfo = []
      const connectionInfo = this.databaseManager.getConnectionInfo(connectionId)
      if (connectionInfo?.type) {
        contextInfo.push(`Database type: ${connectionInfo.type}`)
      }
      if (session.state.currentDatabase) {
        contextInfo.push(`Current database: ${session.state.currentDatabase}`)
      }
      const availableDbs = session.state.availableDatabases || []
      if (availableDbs.length > 0) {
        contextInfo.push(`Available databases: ${availableDbs.join(', ')}`)
      }
      if (session.state.exploredTables.size > 0) {
        contextInfo.push(
          `Previously explored tables: ${Array.from(session.state.exploredTables).join(', ')}`
        )
      }

      const contextualInput =
        contextInfo.length > 0 ? `[Context: ${contextInfo.join('. ')}]\n\n${query}` : query

      // Execute the agent with state context
      logger.info(`Processing query with ${provider}: ${query}`)

      logger.debug('Invoking agent with input:', contextualInput)
      const memoryVars = await session.memory.loadMemoryVariables({})
      logger.debug('Memory state:', JSON.stringify(memoryVars, null, 2))

      const config = { signal, callbacks: [createChatCallbacks(emit)] }
      let result
      try {
        result = await untilAborted(
          session.agent.invoke({ input: contextualInput }, config),
          signal
        )
      } catch (invokeError: any) {
        if (signal.aborted) throw invokeError
        logger.error('Error during agent invoke:', invokeError)
        logger.error('Error stack:', invokeError.stack)

        // Check if this is a Claude-specific message formatting error
        if (provider === 'claude' && invokeError.message?.includes("reading 'map'")) {
          logger.warn('Claude message formatting error detected, attempting without memory')

          // Create a new agent without memory for this request
          const modelWithoutMemory = await this.getModel(provider, model)
          const toolsWithoutMemory = this.createTools(connectionId, session.state, shareRows)

          const promptWithoutMemory = ChatPromptTemplate.fromMessages([
            ['system', systemPrompt(shareRows)],
            ['human', '{input}'],
            ['placeholder', '{agent_scratchpad}']
          ])

          const agentWithoutMemory = createToolCallingAgent({
            llm: modelWithoutMemory,
            tools: toolsWithoutMemory,
            prompt: promptWithoutMemory
          })

          const executorWithoutMemory = new AgentExecutor({
            agent: agentWithoutMemory,
            tools: toolsWithoutMemory,
            maxIterations: 5,
            handleParsingErrors: true
          })

          result = await untilAborted(
            executorWithoutMemory.invoke({ input: contextualInput }, config),
            signal
          )
        } else {
          throw invokeError
        }
      }

      logger.debug('Agent result:', result)

      return { success: true, message: replyText(result.output) }
    } catch (error) {
      if (signal.aborted) return { success: false, cancelled: true }
      logger.error('Error processing query:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    } finally {
      this.running.delete(request.requestId)
    }
  }
  /** Says what a query result shows. Only called when the person shares rows. */
  async explainResult(request: TakeawayRequest): Promise<TakeawayResponse> {
    const { requestId, sessionId, provider, model } = request
    const controller = new AbortController()
    const { signal } = controller
    this.running.set(requestId, controller)

    try {
      const llm = await this.getModel(provider, model)
      const input = describeResult(request)
      const reply = await untilAborted(
        llm.invoke(
          [
            ['system', TAKEAWAY_PROMPT],
            ['human', input]
          ],
          { signal }
        ),
        signal
      )
      const takeaway = parseTakeaway(replyText(reply.content))

      // Lets the next question refer to this result
      const session = this.sessions.get(sessionId)
      if (session?.sharesRows) {
        await session.memory.saveContext(
          { input: `I ran a query.\n${input}` },
          { output: takeaway.text }
        )
      }
      return { success: true, ...takeaway }
    } catch (error) {
      if (signal.aborted) return { success: false, cancelled: true }
      logger.error('Error explaining a result:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    } finally {
      this.running.delete(requestId)
    }
  }
}
