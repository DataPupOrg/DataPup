import { ChatOpenAI } from '@langchain/openai'
import { ChatAnthropic } from '@langchain/anthropic'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import { DynamicStructuredTool } from '@langchain/core/tools'
import { AgentExecutor, createToolCallingAgent } from 'langchain/agents'
import { ChatPromptTemplate, MessagesPlaceholder } from '@langchain/core/prompts'
import { BufferMemory } from 'langchain/memory'
import { z } from 'zod'
import { DatabaseManager } from '../database/manager'
import { SecureStorage } from '../secureStorage'
import { AITools } from './tools'
import { createChatCallbacks } from './chatCallbacks'
import { logger } from '../utils/logger'
import type { AIProvider } from '../../renderer/lib/chat/models'
import type { ChatEvent } from '../../shared/chatEvents'

interface AgentRequest {
  requestId: string
  connectionId: string
  query: string
  database?: string
  provider?: AIProvider
  model?: string
  sessionId?: string // For maintaining conversation context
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
5. You cannot run queries or see their results. The person runs them with the Run button, so never say that a query ran or what it returned.
6. Before a query that changes or deletes data, say plainly what it will change.`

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

  private async getModel(provider: string = 'openai', modelOverride?: string) {
    const apiKey = await this.secureStorage.get(`ai-api-key-${provider}`)
    if (!apiKey) {
      throw new Error(`No API key found for ${provider}`)
    }

    switch (provider) {
      case 'openai':
        return new ChatOpenAI({
          apiKey,
          modelName: modelOverride || 'gpt-4o-mini',
          temperature: 0.1
        })
      case 'openrouter':
        return new ChatOpenAI({
          apiKey,
          modelName: modelOverride || 'openai/gpt-3.5-turbo',
          temperature: 0.1,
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
          model: modelOverride || 'claude-sonnet-4-6',
          temperature: 0.1,
          maxTokens: 4096
        })
      case 'gemini':
        return new ChatGoogleGenerativeAI({
          apiKey,
          model: modelOverride || 'gemini-2.0-flash',
          temperature: 0.1
        })
      default:
        throw new Error(`Unsupported provider: ${provider}`)
    }
  }

  private createTools(connectionId: string, state: AgentState) {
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

    return tools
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
      const { connectionId, query, database, provider = 'openai', sessionId, model } = request

      // Check if connection is active
      if (!this.databaseManager.isConnected(connectionId)) {
        return {
          success: false,
          error: 'Database connection is not active. Please reconnect and try again.'
        }
      }

      // Get or create session
      const sessionKey = sessionId || `${provider}-${connectionId}-default`
      let session = this.sessions.get(sessionKey)

      if (!session) {
        // Create new session with state
        const state: AgentState = {
          currentDatabase: database,
          availableDatabases: [],
          exploredTables: new Set(),
          toolResultsCache: new Map()
        }

        const modelInstance = await this.getModel(provider, model)
        const tools = this.createTools(connectionId, state)

        // Create memory with chat history
        // For Claude, we need to be careful about message formatting
        const memory = new BufferMemory({
          memoryKey: 'chat_history',
          inputKey: 'input',
          outputKey: 'output',
          returnMessages: true,
          // Add AI prefix to help with formatting
          aiPrefix: 'Assistant',
          humanPrefix: 'Human'
        })

        const prompt = ChatPromptTemplate.fromMessages([
          ['system', SYSTEM_PROMPT],
          new MessagesPlaceholder('chat_history'),
          ['human', '{input}'],
          ['placeholder', '{agent_scratchpad}']
        ])

        const agentModel = createToolCallingAgent({
          llm: modelInstance,
          tools,
          prompt
        })

        const agent = new AgentExecutor({
          agent: agentModel,
          tools,
          memory,
          maxIterations: 15,
          handleParsingErrors: true
        })

        session = { agent, memory, state }
        this.sessions.set(sessionKey, session)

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
          const toolsWithoutMemory = this.createTools(connectionId, session.state)

          const promptWithoutMemory = ChatPromptTemplate.fromMessages([
            ['system', SYSTEM_PROMPT],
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

      // Parse the output - it can be a string or array of message objects
      let outputText = ''

      if (typeof result.output === 'string') {
        outputText = result.output
      } else if (Array.isArray(result.output)) {
        // Handle array of message objects
        outputText = result.output
          .filter((msg: any) => msg.type === 'text')
          .map((msg: any) => msg.text)
          .join('\n')
      } else if (result.output && typeof result.output === 'object' && 'text' in result.output) {
        outputText = result.output.text
      }

      return { success: true, message: outputText }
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
}
