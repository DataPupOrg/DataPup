import { describe, expect, it } from 'vitest'
import { describeSchema, describeTable } from './schemaContext'

const table = (name: string, columnCount = 1) => ({
  name,
  columns: Array.from({ length: columnCount }, (_, index) => ({
    name: `column_${index}`,
    type: 'text',
    isPrimaryKey: false
  })),
  references: []
})

describe('describeTable', () => {
  it('marks keys and links', () => {
    const orders = {
      name: 'orders',
      columns: [
        { name: 'id', type: 'integer', isPrimaryKey: true },
        { name: 'customer_id', type: 'integer', isPrimaryKey: false }
      ],
      references: [{ column: 'customer_id', table: 'customers', targetColumn: 'id' }]
    }
    expect(describeTable(orders)).toBe(
      'orders (id integer key, customer_id integer -> customers.id)'
    )
  })

  it('cuts very wide tables', () => {
    expect(describeTable(table('wide', 200))).toMatch(/column_79 text, 120 more columns\)$/)
  })
})

describe('describeSchema', () => {
  it('tells an empty database from a connection without one', () => {
    expect(describeSchema([], '', 'shop')).toBe('It has no tables.')
    expect(describeSchema([], '')).toContain('No database is selected')
  })

  it('describes every table of a small database', () => {
    expect(describeSchema([table('a'), table('b')], '')).toBe(
      'All tables and columns:\na (column_0 text)\nb (column_0 text)'
    )
  })

  it('describes only the tables in the question when there are too many', () => {
    const tables = Array.from({ length: 3000 }, (_, index) => table(`public.table_${index}`, 5))
    const text = describeSchema(tables, 'How big is Table_7?')
    expect(text).toContain('public.table_7 (column_0 text')
    expect(text).not.toContain('public.table_8 (')
    expect(text).toMatch(/and \d+ more, use searchTables/)
    expect(text.length).toBeLessThan(10_000)
  })
})
