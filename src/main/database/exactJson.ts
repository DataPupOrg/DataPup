type Reviver = (key: string, value: unknown) => unknown

/**
 * Parses JSON, but keeps numbers as text when a JavaScript number would round them,
 * such as whole numbers above 2^53.
 */
export function parseExact<T>(text: string): T {
  if (!/[\d.]{16}/.test(text)) return JSON.parse(text)

  const keepExact = (_key: string, value: unknown, context: { source?: string }) => {
    const { source = '' } = context
    // JavaScript writes 1e+30 where databases write 1e30
    const isRounded =
      typeof value === 'number' &&
      source.length >= 16 &&
      String(value).replace('e+', 'e') !== source.replace('e+', 'e')
    return isRounded ? source : value
  }
  // The types do not know the third argument yet
  return JSON.parse(text, keepExact as Reviver)
}
