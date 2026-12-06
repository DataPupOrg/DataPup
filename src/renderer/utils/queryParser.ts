/**
 * Replace comments and string literal contents with spaces, keeping the
 * length of the query so indexes map back to the original text.
 * Assumes standard SQL quoting, where a quote is escaped by doubling it.
 */
export function maskCommentsAndStrings(query: string): string {
  let masked = ''
  let i = 0

  while (i < query.length) {
    const char = query[i]
    const next = query[i + 1]

    if (char === '-' && next === '-') {
      const newline = query.indexOf('\n', i)
      const end = newline === -1 ? query.length : newline
      masked += ' '.repeat(end - i)
      i = end
    } else if (char === '/' && next === '*') {
      const close = query.indexOf('*/', i + 2)
      const end = close === -1 ? query.length : close + 2
      masked += ' '.repeat(end - i)
      i = end
    } else if (char === "'" || char === '"' || char === '`') {
      const close = query.indexOf(char, i + 1)
      const closed = close !== -1
      const end = closed ? close + 1 : query.length
      masked += char + ' '.repeat(end - i - (closed ? 2 : 1)) + (closed ? char : '')
      i = end
    } else {
      masked += char
      i++
    }
  }

  return masked
}

export function isSelectQuery(query: string): boolean {
  const trimmed = maskCommentsAndStrings(query).trim().toUpperCase()
  return trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')
}

export function hasLimitClause(query: string): boolean {
  return /\bLIMIT\s+\d+/i.test(maskCommentsAndStrings(query))
}

/**
 * Add a LIMIT clause to a SELECT query if it doesn't have one.
 * Trailing comments and the trailing semicolon are dropped.
 */
export function addLimitToQuery(query: string, limit: number): string {
  if (!isSelectQuery(query) || hasLimitClause(query)) {
    return query
  }

  const masked = maskCommentsAndStrings(query)
  let end = masked.trimEnd().length
  if (masked[end - 1] === ';') {
    end = masked.slice(0, end - 1).trimEnd().length
  }

  return `${query.slice(0, end).trim()} LIMIT ${limit}`
}

export function getLimitFromQuery(query: string): number | null {
  const limitMatch = maskCommentsAndStrings(query).match(/\bLIMIT\s+(\d+)/i)
  if (limitMatch && limitMatch[1]) {
    return parseInt(limitMatch[1], 10)
  }
  return null
}

/**
 * Heuristic estimate of whether a query might return a large result set.
 */
export function mightReturnLargeResultSet(query: string): boolean {
  const masked = maskCommentsAndStrings(query)

  if (masked.toUpperCase().includes('SELECT *') && !hasLimitClause(query)) {
    return true
  }

  // Aggregates typically return small results
  if (/\b(COUNT|SUM|AVG|MIN|MAX|GROUP BY)\b/i.test(masked)) {
    return false
  }

  return isSelectQuery(query) && !hasLimitClause(query)
}
