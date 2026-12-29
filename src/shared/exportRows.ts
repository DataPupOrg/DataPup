import { cellText } from './cellText'

export type ExportFormat = 'csv' | 'json'
export type Row = Record<string, unknown>

/** Turns rows into the text of a file, one batch at a time. */
export interface RowSerializer {
  batch: (rows: Row[]) => string
  end: () => string
}

function csvValue(value: unknown): string {
  const text = cellText(value)
  // Quotes tell an empty text from a NULL
  if (value === '') return '""'
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function csvSerializer(): RowSerializer {
  let columns: string[] | undefined
  return {
    batch: (rows) => {
      if (rows.length === 0) return ''
      const lines: string[] = []
      if (!columns) {
        columns = Object.keys(rows[0])
        lines.push(columns.map(csvValue).join(','))
      }
      for (const row of rows) lines.push(columns.map((name) => csvValue(row[name])).join(','))
      return `${lines.join('\n')}\n`
    },
    end: () => ''
  }
}

function jsonValue(value: unknown): unknown {
  // JSON has no binary data, and turns NaN and Infinity into null
  const isBinary = value instanceof Uint8Array
  const isUnsupportedNumber = typeof value === 'number' && !Number.isFinite(value)
  return isBinary || isUnsupportedNumber ? cellText(value) : value
}

function jsonSerializer(): RowSerializer {
  let isEmpty = true
  return {
    batch: (rows) => {
      if (rows.length === 0) return ''
      const lines = rows.map((row) =>
        JSON.stringify(
          Object.fromEntries(Object.entries(row).map(([name, value]) => [name, jsonValue(value)]))
        )
      )
      const start = isEmpty ? '[\n' : ',\n'
      isEmpty = false
      return start + lines.join(',\n')
    },
    end: () => (isEmpty ? '[]\n' : '\n]\n')
  }
}

export const createSerializer = (format: ExportFormat): RowSerializer =>
  format === 'csv' ? csvSerializer() : jsonSerializer()

export function serializeRows(rows: Row[], format: ExportFormat): string {
  const serializer = createSerializer(format)
  return serializer.batch(rows) + serializer.end()
}
