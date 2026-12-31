import { ChatOpenAI } from '@langchain/openai'
import { ChatAnthropic } from '@langchain/anthropic'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { DatabaseManager } from '../database/manager'
import { SecureStorage } from '../secureStorage'
import { logger } from '../utils/logger'
import { runAgent } from './agentLoop'
import { recentTurns, toMessages, type HistoryTurn } from './history'
import { buildSystemPrompt, type DatabaseContext } from './prompt'
import { reviewQueries } from './queryReview'
import { ReplyLimit } from './replyLimit'
import { describeSchema } from './schemaContext'
import { AITools } from './tools'
import { createChatTools } from './tools/chatTools'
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

interface ChatSession {
  turns: HistoryTurn[]
}

const MAX_SESSIONS = 20
/** A lookup waits behind a query the person is running, so do not hold up the answer for it. */
const LOOKUP_TIMEOUT_MS = 5000

/** Rejects as soon as the signal aborts, even while a tool is still busy. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const aborted = new Promise<never>((_, reject) => {
    const fail = () => reject(new Error('Cancelled'))
    if (signal.aborted) fail()
    signal.addEventListener('abort', fail, { once: true })
  })
  return Promise.race([work, aborted])
}

/** The result, or undefined when it fails or takes too long. */
async function within<T>(milliseconds: number, work: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), milliseconds)
  })
  try {
    return await Promise.race([work, timeout])
  } catch (error) {
    logger.warn('A database lookup for the chat failed:', error)
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/** Each retry uses up quota, and the chat has a button to try again. */
const MAX_RETRIES = 2

/**
 * LangChain does not recognize an aborted Gemini request and sends it again, which uses up
 * quota for an answer nobody sees. Only a server or network failure is worth a retry.
 */
export function stopGeminiRetry(error: { message?: string; status?: number }): void {
  const isAborted = /request aborted/i.test(error.message ?? '')
  if (isAborted || (error.status && error.status < 500)) throw error
}

export class LangChainAgent {
  private databaseManager: DatabaseManager
  private secureStorage: SecureStorage
  private sessions: Map<string, ChatSession> = new Map()
  private running: Map<string, AbortController> = new Map()

  constructor(databaseManager: DatabaseManager, secureStorage: SecureStorage) {
    this.databaseManager = databaseManager
    this.secureStorage = secureStorage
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
          maxRetries: MAX_RETRIES,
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
          maxRetries: MAX_RETRIES,
          configuration: {
            baseURL: 'https://openrouter.ai/api/v1',
            defaultHeaders: {
              'X-Title': 'DataPup'
            }
          } as any
        })
      case 'trustedrouter':
        return new ChatOpenAI({
          apiKey,
          model,
          maxRetries: MAX_RETRIES,
          configuration: {
            baseURL: 'https://api.trustedrouter.com/v1',
            defaultHeaders: {
              'X-Title': 'DataPup'
            }
          } as any
        })
      case 'aiapi-network':
        return new ChatOpenAI({
          apiKey,
          model,
          maxRetries: MAX_RETRIES,
          configuration: {
            baseURL: 'https://api.aiapi.network/v1',
            // The client also adds headers from OPENAI_ORG_ID, OPENAI_PROJECT_ID and
            // OPENAI_CUSTOM_HEADERS. Those are for OpenAI, so only these three are sent.
            fetch: (url, init) =>
              fetch(url, {
                ...init,
                headers: {
                  Authorization: `Bearer ${apiKey}`,
                  'Content-Type': 'application/json',
                  'X-Title': 'DataPup'
                }
              })
          }
        })
      case 'claude':
        return new ChatAnthropic({
          apiKey,
          model,
          maxRetries: MAX_RETRIES,
          // Thinking counts towards the limit
          maxTokens: 16000
        })
      case 'gemini':
        return new ChatGoogleGenerativeAI({
          apiKey,
          model,
          maxRetries: MAX_RETRIES,
          onFailedAttempt: stopGeminiRetry
        })
      default:
        throw new Error(`Unsupported provider: ${provider}`)
    }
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
    const {
      requestId,
      connectionId,
      query,
      provider = 'openai',
      model,
      shareRows = false
    } = request
    const controller = new AbortController()
    const { signal } = controller
    this.running.set(requestId, controller)

    const emit = (event: ChatEvent) => {
      if (!signal.aborted) onEvent(event)
    }

    try {
      if (!this.databaseManager.isConnected(connectionId)) {
        return {
          success: false,
          error: 'Database connection is not active. Please reconnect and try again.'
        }
      }

      const session = this.getSession(request.sessionId || `${provider}-${connectionId}-default`)
      // Answers can repeat rows the model has read, so forget them when sharing is turned off
      if (!shareRows) session.turns = session.turns.filter((turn) => !turn.sharedRows)

      const info = this.databaseManager.getConnectionInfo(connectionId)
      const database = request.database || info?.database || undefined
      const tools = new AITools(this.databaseManager, connectionId, database)
      const llm = await this.getModel(provider, model)
      const context = await untilAborted(
        this.readContext(tools, query, info?.type, database),
        signal
      )

      const answer = await untilAborted(
        runAgent({
          model: llm,
          tools: createChatTools(tools, shareRows),
          messages: [
            new SystemMessage(buildSystemPrompt(context, shareRows)),
            ...toMessages(recentTurns(session.turns)),
            new HumanMessage(query)
          ],
          review: (text) =>
            reviewQueries(text, (sql) => within(LOOKUP_TIMEOUT_MS, tools.findQueryError(sql))),
          emit,
          signal
        }),
        signal
      )
      if (answer) session.turns.push({ question: query, answer, sharedRows: shareRows })
      return { success: true, message: answer }
    } catch (error) {
      if (signal.aborted) return { success: false, cancelled: true }
      logger.error('Error processing query:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    } finally {
      this.running.delete(requestId)
    }
  }

  private getSession(id: string): ChatSession {
    const session = this.sessions.get(id) ?? { turns: [] }
    // Map keeps insertion order, so the first key is the chat that was used least recently
    this.sessions.delete(id)
    this.sessions.set(id, session)
    if (this.sessions.size > MAX_SESSIONS) {
      this.sessions.delete(this.sessions.keys().next().value!)
    }
    return session
  }

  /** What the model should know up front. A slow or failing lookup is left to the tools. */
  private async readContext(
    tools: AITools,
    question: string,
    type?: string,
    database?: string
  ): Promise<DatabaseContext> {
    const [overview, databases] = await Promise.all([
      within(LOOKUP_TIMEOUT_MS, tools.getOverview()),
      // A PostgreSQL connection cannot reach other databases
      type === 'postgresql' ? undefined : within(LOOKUP_TIMEOUT_MS, tools.listDatabases())
    ])
    return {
      type,
      database,
      otherDatabases: databases?.databases?.filter((name) => name !== database) ?? [],
      schema: overview?.tables && describeSchema(overview.tables, question, database)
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
      const limit = new ReplyLimit(signal)
      const reply = await untilAborted(
        limit.wait(
          llm.invoke(
            [
              ['system', TAKEAWAY_PROMPT],
              ['human', input]
            ],
            { signal: limit.signal }
          )
        ),
        signal
      )
      const takeaway = parseTakeaway(reply.text)

      // Lets the next question refer to this result
      this.sessions.get(sessionId)?.turns.push({
        question: `I ran a query.\n${input}`,
        answer: takeaway.text,
        sharedRows: true
      })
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
