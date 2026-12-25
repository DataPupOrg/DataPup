import type { TableOverview } from '../database/interface'

/** About 6,000 tokens for table descriptions and 1,500 for names. */
const MAX_TABLES_LENGTH = 24_000
const MAX_NAMES_LENGTH = 6_000
const MAX_COLUMNS = 80
const MAX_TYPE_LENGTH = 80

/** PostgreSQL lists tables with their schema, but people rarely type it. */
const shortName = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase()

/** One line per table, such as `orders (id integer key, customer_id integer -> customers.id)`. */
export function describeTable({ name, columns, references }: TableOverview): string {
  const parts = columns.slice(0, MAX_COLUMNS).map((column) => {
    const targets = references
      .filter((reference) => reference.column === column.name)
      .map(({ table, targetColumn }) => ` -> ${targetColumn ? `${table}.${targetColumn}` : table}`)
    const key = column.isPrimaryKey ? ' key' : ''
    return (
      `${column.name} ${column.type.slice(0, MAX_TYPE_LENGTH)}`.trimEnd() + key + targets.join('')
    )
  })
  const hidden = columns.length - parts.length
  if (hidden > 0) parts.push(`${hidden} more columns`)
  return `${name} (${parts.join(', ')})`
}

/** The leading items that fit in `maxLength` characters. */
function takeFitting(items: string[], maxLength: number): string[] {
  let length = 0
  const end = items.findIndex((item) => (length += item.length + 1) > maxLength)
  return end === -1 ? items : items.slice(0, end)
}

/**
 * Describes the tables of a database for the model. When they do not all fit, the tables
 * the question names keep their columns and the others are listed by name.
 */
export function describeSchema(
  tables: TableOverview[],
  question: string,
  database?: string
): string {
  if (tables.length === 0) {
    // A MySQL connection does not need a database
    return database ? 'It has no tables.' : 'No database is selected. Look up tables by database.'
  }

  const lines = tables.map(describeTable)
  if (takeFitting(lines, MAX_TABLES_LENGTH).length === lines.length) {
    return `All tables and columns:\n${lines.join('\n')}`
  }

  const words = new Set(question.toLowerCase().split(/[^\p{L}\p{N}_$]+/u))
  const isNamed = ({ name }: TableOverview) =>
    words.has(shortName(name)) || words.has(shortName(name).replace(/s$/, ''))
  const described = takeFitting(tables.filter(isNamed).map(describeTable), MAX_TABLES_LENGTH)
  const names = takeFitting(
    tables.map((table) => table.name),
    MAX_NAMES_LENGTH
  )
  const hidden = tables.length - names.length

  return [
    `${tables.length} tables, too many to describe. Look up the columns you need.`,
    `Tables: ${names.join(', ')}${hidden > 0 ? ` and ${hidden} more, use searchTables` : ''}`,
    ...(described.length > 0 ? ['Columns of the tables in the question:', ...described] : [])
  ].join('\n')
}
