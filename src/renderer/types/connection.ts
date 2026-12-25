export interface Connection {
  id: string
  name: string
  type: string
  host: string
  port: number
  database: string
  username: string
  secure?: boolean
  allowSelfSigned?: boolean
  readonly?: boolean
  createdAt: string
  lastUsed?: string
}
