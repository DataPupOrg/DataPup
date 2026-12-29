import { serializeRows } from '../../shared/exportRows'
import { cellText } from '../../shared/cellText'

export function exportToCSV(data: any[], filename: string = 'export.csv') {
  if (!data || data.length === 0) {
    console.warn('No data to export')
    return
  }

  downloadFile(serializeRows(data, 'csv'), filename, 'text/csv')
}

export function exportToJSON(data: any[], filename: string = 'export.json') {
  if (!data || data.length === 0) {
    console.warn('No data to export')
    return
  }

  downloadFile(serializeRows(data, 'json'), filename, 'application/json')
}

export function exportToSQL(
  data: any[],
  tableName: string = 'exported_data',
  filename: string = 'export.sql'
) {
  if (!data || data.length === 0) {
    console.warn('No data to export')
    return
  }

  const headers = Object.keys(data[0])

  // Create INSERT statements
  const sqlStatements = data.map((row) => {
    const values = headers.map((header) => {
      const value = row[header]
      if (value === null || value === undefined) return 'NULL'
      if (typeof value === 'number') return value
      if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
      return `'${escapeSQL(cellText(value))}'`
    })

    return `INSERT INTO ${tableName} (${headers.join(', ')}) VALUES (${values.join(', ')});`
  })

  const sqlContent = sqlStatements.join('\n')
  downloadFile(sqlContent, filename, 'text/plain')
}

function escapeSQL(value: string): string {
  return value.replace(/'/g, "''")
}

function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)

  // Clean up
  setTimeout(() => URL.revokeObjectURL(url), 100)
}
