export interface Connection {
  id: string
  name: string
  type: string
  host: string
  port: number
  database: string
  username: string
  secure?: boolean
  readonly?: boolean
  createdAt: string
  lastUsed?: string
}
