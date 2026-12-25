export interface TakeawayRequest {
  requestId: string
  sessionId: string
  provider: string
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
