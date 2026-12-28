import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState
} from 'react'
import {
  findProvider,
  pickerModels,
  resolveModel,
  type AIModelDescriptor,
  type AIProvider
} from '../lib/chat/models'
import { askAboutTables, isSameTable, type TableRef } from '../lib/chat/tables'
import { turnsReducer, type ChatTurn } from '../lib/chat/turns'
import type { TakeawayResponse } from '../../shared/takeaway'
import type { QueryExecutionResult } from '../types/tabs'

const PROVIDER_KEY = 'datapup-ai-provider'
const MODEL_KEY = 'datapup-ai-model'
const SHARE_ROWS_KEY = 'datapup-share-rows'

const TAKEAWAY_ROWS = 20

export interface Takeaway {
  status: 'working' | 'done' | 'failed'
  text?: string
  followUps?: string[]
  error?: string
}

export interface QueryRun {
  status: 'running' | 'done' | 'failed'
  rowCount?: number
  executionTime?: number
  error?: string
  takeaway?: Takeaway
}

interface ChatContextType {
  turns: ChatTurn[]
  isWorking: boolean
  /** State of each query block, by block id. */
  runs: Record<string, QueryRun>
  provider: AIProvider
  /** A chat can hold rows shared with its provider, so it must not move to another one. */
  isProviderLocked: boolean
  model: string
  /** The models to choose from. */
  models: AIModelDescriptor[]
  keyStatus: 'checking' | 'missing' | 'ready'
  isEditingKey: boolean
  /** Whether the model may read rows from the database. */
  shareRows: boolean
  setShareRows: (share: boolean) => void
  setProvider: (provider: AIProvider) => void
  setModel: (model: string) => void
  setIsEditingKey: (editing: boolean) => void
  saveApiKey: (key: string) => Promise<boolean>
  /** Tables that go with the next question. */
  tables: TableRef[]
  /** Adds a table to the next question and shows the chat. */
  addTable: (table: TableRef) => void
  removeTable: (table: TableRef) => void
  /** Sends what was typed, together with the tables. */
  send: (question: string) => void
  showChat: () => void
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
  onShowChat: () => void
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Unknown error occurred'

export function ChatProvider({
  children,
  connectionId,
  onRunQuery,
  onShowChat
}: ChatProviderProps) {
  const [turns, dispatch] = useReducer(turnsReducer, [])
  const [runs, setRuns] = useState<Record<string, QueryRun>>({})
  const [tables, setTables] = useState<TableRef[]>([])
  const [provider, setProviderState] = useState<AIProvider>(
    () => findProvider(localStorage.getItem(PROVIDER_KEY) ?? '')?.id ?? 'openai'
  )
  const [model, setModelState] = useState(() =>
    resolveModel(provider, localStorage.getItem(MODEL_KEY))
  )
  const [liveModels, setLiveModels] = useState<Partial<Record<AIProvider, AIModelDescriptor[]>>>({})
  const [keyStatus, setKeyStatus] = useState<ChatContextType['keyStatus']>('checking')
  const [isEditingKey, setIsEditingKey] = useState(false)
  const [shareRows, setShareRowsState] = useState(
    () => localStorage.getItem(SHARE_ROWS_KEY) === 'true'
  )
  const shareRowsRef = useRef(shareRows)
  /** Takeaways being written: request id by block id. */
  const takeawayRequests = useRef(new Map<string, string>())
  const chatCount = useRef(0)
  const sessionId = useRef(crypto.randomUUID())
  const activeRequest = useRef<string | null>(null)

  useEffect(() => {
    let current = true
    setKeyStatus('checking')
    window.api.secureStorage
      .has(`ai-api-key-${provider}`)
      .then((hasKey) => current && setKeyStatus(hasKey ? 'ready' : 'missing'))
      .catch(() => current && setKeyStatus('missing'))
    return () => {
      current = false
    }
  }, [provider])

  useEffect(() => {
    if (!findProvider(provider)?.modelsUrl) return
    let current = true
    window.api.ai
      .listModels(provider)
      .then(({ success, models }) => {
        if (!current || !success) return
        setLiveModels((prev) => ({ ...prev, [provider]: models }))
        setModelState((chosen) => resolveModel(provider, chosen, models))
      })
      .catch(() => {})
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

  const cancelTakeaway = useCallback((blockId: string) => {
    const id = takeawayRequests.current.get(blockId)
    if (!id) return
    takeawayRequests.current.delete(blockId)
    setRuns((prev) => ({ ...prev, [blockId]: { ...prev[blockId], takeaway: undefined } }))
    void window.api.ai.cancel(id)
  }, [])

  const cancelTakeaways = useCallback(
    () => [...takeawayRequests.current.keys()].forEach(cancelTakeaway),
    [cancelTakeaway]
  )

  useEffect(
    () => () => {
      cancelActive()
      cancelTakeaways()
    },
    [cancelActive, cancelTakeaways]
  )

  const setShareRows = (share: boolean) => {
    if (!share) cancelTakeaways()
    shareRowsRef.current = share
    setShareRowsState(share)
    localStorage.setItem(SHARE_ROWS_KEY, String(share))
  }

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
        model,
        shareRows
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

  const addTable = (table: TableRef) => {
    setTables((prev) => [...prev.filter((other) => !isSameTable(other, table)), table])
    onShowChat()
  }

  const removeTable = (table: TableRef) =>
    setTables((prev) => prev.filter((other) => !isSameTable(other, table)))

  const send = (text: string) => {
    const { question, prompt } = askAboutTables(text, tables)
    setTables([])
    void ask(question, prompt)
  }

  const retry = (turn: ChatTurn) => {
    if (activeRequest.current) return
    dispatch({ type: 'remove', id: turn.id })
    void ask(turn.question, turn.prompt)
  }

  const newChat = () => {
    cancelActive()
    cancelTakeaways()
    chatCount.current += 1
    sessionId.current = crypto.randomUUID()
    setRuns({})
    dispatch({ type: 'clear' })
  }

  const updateRun = (blockId: string, changes: Partial<QueryRun>) =>
    setRuns((prev) =>
      prev[blockId] ? { ...prev, [blockId]: { ...prev[blockId], ...changes } } : prev
    )

  const explainRun = async (
    blockId: string,
    question: string,
    sql: string,
    result: QueryExecutionResult
  ) => {
    const requestId = crypto.randomUUID()
    takeawayRequests.current.set(blockId, requestId)
    updateRun(blockId, { takeaway: { status: 'working' } })

    let reply: TakeawayResponse
    try {
      reply = await window.api.ai.explainResult({
        requestId,
        sessionId: sessionId.current,
        provider,
        model,
        question,
        sql,
        rows: result.data?.slice(0, TAKEAWAY_ROWS) ?? [],
        rowCount: result.rowCount ?? 0
      })
    } catch (error) {
      reply = { success: false, error: errorText(error) }
    }

    // A newer run, a new chat or turning sharing off replaces this request
    if (takeawayRequests.current.get(blockId) !== requestId) return
    takeawayRequests.current.delete(blockId)
    updateRun(blockId, {
      takeaway: reply.success
        ? { status: 'done', text: reply.text, followUps: reply.followUps }
        : { status: 'failed', error: reply.error }
    })
  }

  const runQuery = async (blockId: string, sql: string, title: string) => {
    if (runs[blockId]?.status === 'running') return
    const chat = chatCount.current

    cancelTakeaway(blockId)
    setRuns((prev) => ({ ...prev, [blockId]: { status: 'running' } }))
    let result: QueryExecutionResult
    try {
      result = await onRunQuery(blockId, sql, title)
    } catch (error) {
      result = { success: false, message: errorText(error) }
    }
    if (chat !== chatCount.current) return

    if (result.cancelled) {
      setRuns(({ [blockId]: _cancelled, ...rest }) => rest)
      return
    }
    if (!result.success) {
      updateRun(blockId, { status: 'failed', error: result.error || result.message })
      return
    }
    updateRun(blockId, {
      status: 'done',
      rowCount: result.rowCount,
      executionTime: result.executionTime
    })
    if (shareRowsRef.current && result.data?.length) {
      void explainRun(blockId, title, sql, result)
    }
  }

  const value: ChatContextType = {
    turns,
    isWorking: turns.some((turn) => turn.status === 'working'),
    runs,
    provider,
    isProviderLocked: turns.some((turn) => turn.status !== 'failed'),
    model,
    models: pickerModels(provider, model, liveModels[provider]),
    keyStatus,
    isEditingKey,
    shareRows,
    setShareRows,
    setProvider,
    setModel,
    setIsEditingKey,
    saveApiKey,
    tables,
    addTable,
    removeTable,
    send,
    showChat: onShowChat,
    ask,
    retry,
    stop: cancelActive,
    newChat,
    runQuery
  }

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
