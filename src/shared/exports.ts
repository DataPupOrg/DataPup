import type { ExportFormat } from './exportRows'

/** What to read: a table with the filters and order on screen, or a SELECT. */
export type ExportSource =
  | {
      table: string
      database?: string
      filters?: { column: string; operator: string; value?: unknown }[]
      orderBy?: { column: string; direction: 'asc' | 'desc' }[]
    }
  | { sql: string }

export interface ExportRequest {
  id: string
  connectionId: string
  source: ExportSource
  format: ExportFormat
  fileName: string
}

export type ExportResult =
  | { status: 'saved'; path: string; rows: number }
  | { status: 'cancelled' }
  | { status: 'failed'; error: string }

export interface ExportProgress {
  id: string
  rows: number
}
