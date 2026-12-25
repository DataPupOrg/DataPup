import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createIntellisenseProvider } from '.'

const monaco = {
  languages: { CompletionItemKind: { Keyword: 0, Class: 1, Function: 2, Field: 3 } }
} as any

const getDatabases = vi.fn()
const getTables = vi.fn()

beforeEach(() => {
  getDatabases.mockReset().mockResolvedValue({ success: true, databases: ['shop'] })
  getTables.mockReset().mockResolvedValue({ success: true, tables: ['users'] })
  vi.stubGlobal('window', {
    api: {
      database: {
        getDatabases,
        getTables,
        getTableSchema: async () => ({
          success: true,
          schema: [{ name: 'id', type: 'int', nullable: false }]
        })
      }
    }
  })
})

afterEach(() => vi.unstubAllGlobals())

async function complete(databaseType: string, text: string) {
  const provider = createIntellisenseProvider(monaco, { connectionId: 'c1', databaseType })
  const model = {
    getValueInRange: () => text,
    getLineContent: () => text,
    getWordUntilPosition: () => ({ startColumn: text.length + 1, endColumn: text.length + 1 })
  }
  const position = { lineNumber: 1, column: text.length + 1 }
  const { suggestions } = await provider.provideCompletionItems(model, position)
  return new Map(suggestions.map((item) => [item.label, item.insertText]))
}

describe('table suggestions', () => {
  it.each(['mysql', 'mariadb', 'clickhouse'])('quotes names for %s', async (type) => {
    const items = await complete(type, 'SELECT * FROM ')
    expect(items.get('users')).toBe('`users`')
    expect(items.get('shop.users')).toBe('`shop`.`users`')
  })

  it.each(['sqlite', 'duckdb'])('quotes names for %s only when needed', async (type) => {
    getTables.mockResolvedValue({ success: true, tables: ['users', 'user list'] })
    const items = await complete(type, 'SELECT * FROM ')
    expect(items.get('users')).toBe('users')
    expect(items.get('user list')).toBe('"user list"')
  })

  it('uses schema.table for PostgreSQL', async () => {
    getTables.mockResolvedValue({ success: true, tables: ['public.users'] })
    const items = await complete('postgresql', 'SELECT * FROM ')
    expect(items.get('public.users')).toBe('public.users')
  })
})

describe('column suggestions', () => {
  it.each(['users', '`users`', 'shop.users', '`shop`.`users`'])(
    'finds columns when the query names the table as %s',
    async (table) => {
      const items = await complete('mysql', `SELECT * FROM ${table} u WHERE `)
      expect(items.get('id')).toBe('`id`')
      expect(items.get('u.id')).toBe('`u`.`id`')
    }
  )

  it('quotes each part of a qualified name', async () => {
    const items = await complete('clickhouse', 'SELECT * FROM shop.users WHERE ')
    expect(items.get('shop.users.id')).toBe('`shop`.`users`.`id`')
  })

  it('finds PostgreSQL columns by schema and table', async () => {
    getTables.mockResolvedValue({ success: true, tables: ['public.users'] })
    const items = await complete('postgresql', 'SELECT * FROM public.users WHERE ')
    expect(items.get('id')).toBe('id')
  })
})

it('rejects unknown database types', () => {
  expect(() =>
    createIntellisenseProvider(monaco, { connectionId: 'c1', databaseType: 'nope' })
  ).toThrow('Unsupported database type: nope')
})
