// Longer numbers can be rounded, so they are sent as text
const SAFE_NUMBER = /^-?(?!(?:\D*\d){16})\d+(\.\d+)?$/
const HEX_BYTES = /^0x(?:[0-9a-f]{2})*$/i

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
export function parseCellText(
  text: string,
  original: unknown
): string | number | boolean | Uint8Array {
  if (typeof original === 'number' && SAFE_NUMBER.test(text)) return Number(text)
  // MySQL shows booleans as 0 and 1
  if (['number', 'boolean'].includes(typeof original) && /^(true|false)$/i.test(text)) {
    return text.toLowerCase() === 'true'
  }
  if (original instanceof Uint8Array && HEX_BYTES.test(text)) {
    return Uint8Array.from(text.slice(2).match(/../g) ?? [], (byte) => parseInt(byte, 16))
  }
  return text
}
