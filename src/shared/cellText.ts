/** The text a value has in a results table, in the box that edits it and in exported files. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Uint8Array) {
    return `0x${Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
