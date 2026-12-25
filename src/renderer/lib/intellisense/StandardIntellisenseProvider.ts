import { IntellisenseProvider } from './IntellisenseProvider'
import type { DatabaseSchema, Position, SQLContext, TableInfo } from './types'

/** Completes the columns of the tables a query mentions, by name and by alias. */
export abstract class StandardIntellisenseProvider extends IntellisenseProvider {
  protected quoteIdentifier(identifier: string): string {
    return `"${identifier.replace(/"/g, '""')}"`
  }

  formatIdentifier(identifier: string): string {
    return /^[A-Za-z_]\w*$/.test(identifier) ? identifier : this.quoteIdentifier(identifier)
  }

  getColumnSuggestions(
    context: SQLContext,
    schema: DatabaseSchema,
    _position: Position,
    range: any
  ): any[] {
    const kind = this.monaco.languages.CompletionItemKind.Field

    const columns = context.availableTables.flatMap((tableName) =>
      (findTable(schema, tableName)?.columns ?? []).map((column) => ({
        label: column.name,
        kind,
        insertText: this.formatIdentifier(column.name),
        detail: `${column.type}${column.nullable ? ' (nullable)' : ' NOT NULL'}`,
        documentation: `Column from ${tableName}`,
        sortText: '4' + column.name,
        range
      }))
    )

    const aliasedColumns = [...context.tableAliases]
      .filter(([alias, tableName]) => alias !== tableName)
      .flatMap(([alias, tableName]) =>
        (findTable(schema, tableName)?.columns ?? []).map((column) => ({
          label: `${alias}.${column.name}`,
          kind,
          insertText: `${this.formatIdentifier(alias)}.${this.formatIdentifier(column.name)}`,
          detail: column.type,
          documentation: `Column from ${tableName}`,
          sortText: `6${alias}.${column.name}`,
          range
        }))
      )

    return [...columns, ...aliasedColumns]
  }
}

/** Queries may name a table without its database, but the schema keys always include it. */
function findTable(schema: DatabaseSchema, name: string): TableInfo | undefined {
  const exact = schema.tables.get(name)
  if (exact) return exact
  return [...schema.tables.values()].find((table) => table.name === name)
}
