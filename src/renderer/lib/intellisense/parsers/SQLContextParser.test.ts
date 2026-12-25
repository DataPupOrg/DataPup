import { describe, expect, it } from 'vitest'
import { SQLContextParser } from './SQLContextParser'

// Parses a query with the cursor at the | marker
function parse(text: string) {
  const [before] = text.split('|')
  const lines = before.split('\n')
  const model = {
    getValueInRange: () => before,
    getLineContent: (line: number) => text.replace('|', '').split('\n')[line - 1]
  }
  return new SQLContextParser().parseContext(model, {
    lineNumber: lines.length,
    column: lines[lines.length - 1].length + 1
  })
}

describe('SQLContextParser', () => {
  it.each([
    ['SEL|', 'keyword', undefined],
    ['SELECT |', 'select', 'SELECT'],
    ['SELECT id|', 'column', 'SELECT'],
    ['SELECT id |', 'select_complete', 'SELECT'],
    ['SELECT * FROM |', 'from', 'FROM'],
    ['SELECT * FROM users WHERE |', 'where', 'WHERE'],
    ['SELECT * FROM users u JOIN |', 'from', 'JOIN'],
    ['SELECT * FROM users\nORDER BY |', 'column', 'ORDER BY']
  ])('%s -> %s', (text, type, clause) => {
    const context = parse(text)
    expect(context.type).toBe(type)
    expect(context.currentClause).toBe(clause)
  })

  it('collects tables and aliases', () => {
    const context = parse('SELECT * FROM users AS u JOIN shop.orders o |')
    expect(context.availableTables).toEqual(['users', 'shop.orders'])
    expect(context.tableAliases.get('u')).toBe('users')
    expect(context.tableAliases.get('o')).toBe('shop.orders')
  })

  it('reads the whole word around the cursor', () => {
    expect(parse('SELECT u.na|me').currentWord).toBe('u.name')
  })
})
