const SAFE_NUMBER = /^-?\d{1,15}(\.\d+)?$/

/** The text a value has in a results table and in the box that edits it. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Uint8Array) {
    return `0x${Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/**
 * The value to save for typed text. Text only becomes a number or a boolean when
 * it replaces one. Otherwise the database converts it to the type of the column,
 * so '00420' and '1.10' stay as typed in a text column.
 */
export function parseCellText(text: string, original: unknown): string | number | boolean {
  if (typeof original === 'number' && SAFE_NUMBER.test(text)) return Number(text)
  if (typeof original === 'boolean' && /^(true|false)$/i.test(text)) {
    return text.toLowerCase() === 'true'
  }
  return text
}
