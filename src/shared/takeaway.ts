import type { AIProvider } from '../renderer/lib/chat/models'

export interface TakeawayRequest {
  requestId: string
  sessionId: string
  provider: AIProvider
  model: string
  question: string
  sql: string
  rows: Record<string, unknown>[]
  rowCount: number
}

export interface TakeawayResponse {
  success: boolean
  text?: string
  followUps?: string[]
  error?: string
  cancelled?: boolean
}
