import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState
} from 'react'
import { findProvider, resolveModel, type AIProvider } from '../lib/chat/models'
import { turnsReducer, type ChatTurn } from '../lib/chat/turns'
import type { QueryExecutionResult } from '../types/tabs'

const PROVIDER_KEY = 'datapup-ai-provider'
const MODEL_KEY = 'datapup-ai-model'

export interface QueryRun {
  status: 'running' | 'done' | 'failed'
  rowCount?: number
  executionTime?: number
  error?: string
}

interface ChatContextType {
  turns: ChatTurn[]
  isWorking: boolean
  /** State of each query block, by block id. */
  runs: Record<string, QueryRun>
  provider: AIProvider
  model: string
  keyStatus: 'checking' | 'missing' | 'ready'
  isEditingKey: boolean
  setProvider: (provider: AIProvider) => void
  setModel: (model: string) => void
  setIsEditingKey: (editing: boolean) => void
  saveApiKey: (key: string) => Promise<boolean>
  /** Asks a question. `prompt` is what the model gets when it differs from what is shown. */
  ask: (question: string, prompt?: string) => void
  retry: (turn: ChatTurn) => void
  stop: () => void
  newChat: () => void
  runQuery: (blockId: string, sql: string, title: string) => Promise<void>
}

const ChatContext = createContext<ChatContextType | undefined>(undefined)

export function useChatContext() {
  const context = useContext(ChatContext)
  if (context === undefined) {
    throw new Error('useChatContext must be used within a ChatProvider')
  }
  return context
}

interface ChatProviderProps {
  children: React.ReactNode
  connectionId: string
  onRunQuery: (blockId: string, sql: string, title: string) => Promise<QueryExecutionResult>
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Unknown error occurred'

export function ChatProvider({ children, connectionId, onRunQuery }: ChatProviderProps) {
  const [turns, dispatch] = useReducer(turnsReducer, [])
  const [runs, setRuns] = useState<Record<string, QueryRun>>({})
  const [provider, setProviderState] = useState<AIProvider>(
    () => findProvider(localStorage.getItem(PROVIDER_KEY) ?? '')?.id ?? 'openai'
  )
  const [model, setModelState] = useState(() =>
    resolveModel(provider, localStorage.getItem(MODEL_KEY))
  )
  const [keyStatus, setKeyStatus] = useState<ChatContextType['keyStatus']>('checking')
  const [isEditingKey, setIsEditingKey] = useState(false)
  const sessionId = useRef(crypto.randomUUID())
  const activeRequest = useRef<string | null>(null)

  useEffect(() => {
    let current = true
    setKeyStatus('checking')
    window.api.secureStorage
      .get(`ai-api-key-${provider}`)
      .then(
        (result) => current && setKeyStatus(result.success && result.value ? 'ready' : 'missing')
      )
      .catch(() => current && setKeyStatus('missing'))
    return () => {
      current = false
    }
  }, [provider])

  useEffect(() => window.api.on('ai:event', (_, event) => dispatch({ type: 'event', event })), [])

  const cancelActive = useCallback(() => {
    const id = activeRequest.current
    if (!id) return
    activeRequest.current = null
    dispatch({ type: 'stop', id })
    void window.api.ai.cancel(id)
  }, [])

  useEffect(() => cancelActive, [cancelActive])

  const setModel = (next: string) => {
    setModelState(next)
    localStorage.setItem(MODEL_KEY, next)
  }

  const setProvider = (next: AIProvider) => {
    setProviderState(next)
    localStorage.setItem(PROVIDER_KEY, next)
    setModel(resolveModel(next))
  }

  const saveApiKey = async (key: string) => {
    const result = await window.api.secureStorage
      .set(`ai-api-key-${provider}`, key)
      .catch(() => ({ success: false }))
    if (result.success) {
      // The main process keeps the old key for as long as a session lives.
      sessionId.current = crypto.randomUUID()
      setKeyStatus('ready')
      setIsEditingKey(false)
    }
    return result.success
  }

  const ask = async (question: string, prompt = question) => {
    if (activeRequest.current || !question.trim()) return

    const id = crypto.randomUUID()
    activeRequest.current = id
    dispatch({ type: 'ask', id, question, prompt, startedAt: Date.now() })

    try {
      const result = await window.api.ai.process({
        requestId: id,
        query: prompt,
        connectionId,
        provider,
        sessionId: sessionId.current,
        model
      })
      if (result.success) {
        dispatch({ type: 'finish', id, text: result.message ?? '' })
      } else if (!result.cancelled) {
        dispatch({ type: 'fail', id, error: result.error ?? 'Unknown error occurred' })
      }
    } catch (error) {
      dispatch({ type: 'fail', id, error: errorText(error) })
    } finally {
      if (activeRequest.current === id) activeRequest.current = null
    }
  }

  const retry = (turn: ChatTurn) => {
    if (activeRequest.current) return
    dispatch({ type: 'remove', id: turn.id })
    void ask(turn.question, turn.prompt)
  }

  const newChat = () => {
    cancelActive()
    sessionId.current = crypto.randomUUID()
    setRuns({})
    dispatch({ type: 'clear' })
  }

  const runQuery = async (blockId: string, sql: string, title: string) => {
    if (runs[blockId]?.status === 'running') return
    const setRun = (run: QueryRun) => setRuns((prev) => ({ ...prev, [blockId]: run }))

    setRun({ status: 'running' })
    try {
      const result = await onRunQuery(blockId, sql, title)
      setRun(
        result.success
          ? { status: 'done', rowCount: result.rowCount, executionTime: result.executionTime }
          : { status: 'failed', error: result.error || result.message }
      )
    } catch (error) {
      setRun({ status: 'failed', error: errorText(error) })
    }
  }

  const value: ChatContextType = {
    turns,
    isWorking: turns.some((turn) => turn.status === 'working'),
    runs,
    provider,
    model,
    keyStatus,
    isEditingKey,
    setProvider,
    setModel,
    setIsEditingKey,
    saveApiKey,
    ask,
    retry,
    stop: cancelActive,
    newChat,
    runQuery
  }

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
