import type { Monaco } from '@monaco-editor/react'
import type { languages } from 'monaco-editor'
import type {
  CompletionList,
  DatabaseSchema,
  IntellisenseOptions,
  Position,
  SQLContext,
  TableInfo
} from './types'
import { DatabaseSchemaCache } from './cache/DatabaseSchemaCache'
import { SQLContextParser } from './parsers/SQLContextParser'

export abstract class IntellisenseProvider {
  protected monaco: Monaco
  protected schemaCache: DatabaseSchemaCache
  protected contextParser: SQLContextParser
  protected options: IntellisenseOptions

  constructor(monaco: Monaco, options: IntellisenseOptions) {
    this.monaco = monaco
    this.options = options
    this.schemaCache = new DatabaseSchemaCache(options.connectionId, options.cacheTimeout)
    this.contextParser = new SQLContextParser()
  }

  abstract getDatabaseSpecificKeywords(): string[]
  abstract getDatabaseSpecificFunctions(): string[]
  abstract formatIdentifier(identifier: string): string
  async provideCompletionItems(model: any, position: Position): Promise<CompletionList> {
    const schema = await this.schemaCache.getSchema()
    const context = this.contextParser.parseContext(model, position)

    // Get the word range at the current position for proper text replacement
    const wordInfo = model.getWordUntilPosition(position)
    const range = {
      startLineNumber: position.lineNumber,
      startColumn: wordInfo.startColumn,
      endLineNumber: position.lineNumber,
      endColumn: wordInfo.endColumn
    }

    const suggestions: languages.CompletionItem[] = []

    switch (context.type) {
      case 'keyword':
        suggestions.push(...this.getKeywordSuggestions(context, schema, position, range))
        break
      case 'from':
        suggestions.push(...this.getTableSuggestions(context, schema, position, range))
        break
      case 'column':
      case 'select':
      case 'where':
        suggestions.push(...this.getColumnSuggestions(context, schema, position, range))
        suggestions.push(...this.getFunctionSuggestions(context, schema, position, range))
        break
      case 'select_complete':
        suggestions.push(...this.getKeywordSuggestions(context, schema, position, range))
        suggestions.push(...this.getColumnSuggestions(context, schema, position, range))
        suggestions.push(...this.getFunctionSuggestions(context, schema, position, range))
        break
      case 'function':
        suggestions.push(...this.getFunctionSuggestions(context, schema, position, range))
        break
      default:
        suggestions.push(...this.getGeneralSuggestions(context, schema, position, range))
    }

    return { suggestions: this.sortAndFilterSuggestions(suggestions, context) }
  }

  protected getKeywordSuggestions(
    _context: SQLContext,
    _schema: DatabaseSchema,
    _position: Position,
    range: any
  ): languages.CompletionItem[] {
    const keywords = [
      'SELECT',
      'FROM',
      'WHERE',
      'JOIN',
      'LEFT',
      'RIGHT',
      'INNER',
      'OUTER',
      'ON',
      'GROUP BY',
      'ORDER BY',
      'HAVING',
      'LIMIT',
      'OFFSET',
      'UNION',
      'EXCEPT',
      'INTERSECT',
      'AS',
      'AND',
      'OR',
      'NOT',
      'IN',
      'EXISTS',
      'BETWEEN',
      'LIKE',
      'IS NULL',
      'IS NOT NULL',
      ...this.getDatabaseSpecificKeywords()
    ]

    return keywords.map((keyword) => ({
      label: keyword,
      kind: this.monaco.languages.CompletionItemKind.Keyword,
      insertText: keyword,
      detail: 'SQL Keyword',
      sortText: '0' + keyword,
      range
    }))
  }

  protected getTableSuggestions(
    _context: SQLContext,
    schema: DatabaseSchema,
    position: Position,
    range: any
  ): languages.CompletionItem[] {
    const suggestions: languages.CompletionItem[] = []

    schema.tables.forEach((table, fullName) => {
      const [database, tableName] = fullName.split('.')
      const formattedName = this.formatIdentifier(tableName)
      const formattedFullName = `${this.formatIdentifier(database)}.${formattedName}`

      suggestions.push({
        label: tableName,
        kind: this.monaco.languages.CompletionItemKind.Class,
        insertText: formattedName,
        detail: `Table in ${database}`,
        documentation: `Columns: ${table.columns.map((c) => c.name).join(', ')}`,
        sortText: '1' + tableName,
        range
      })

      if (database !== this.options.currentDatabase) {
        suggestions.push({
          label: fullName,
          kind: this.monaco.languages.CompletionItemKind.Class,
          insertText: formattedFullName,
          detail: 'Fully qualified table name',
          documentation: `Columns: ${table.columns.map((c) => c.name).join(', ')}`,
          sortText: '2' + fullName,
          range: {
            startLineNumber: position.lineNumber,
            startColumn: position.column,
            endLineNumber: position.lineNumber,
            endColumn: position.column
          }
        })
      }
    })

    return suggestions
  }

  // Finds a table by the name used in the query, which may be quoted or omit
  // the leading database or schema parts of the cache key.
  protected findTable(schema: DatabaseSchema, tableName: string): TableInfo | undefined {
    const name = tableName.replace(/[`"]/g, '')
    const exact = schema.tables.get(name)
    if (exact) return exact

    for (const [key, table] of schema.tables) {
      if (key.endsWith(`.${name}`)) return table
    }
    return undefined
  }

  protected getTableDisplayName(tableName: string): string {
    return tableName.replace(/[`"]/g, '')
  }

  protected getColumnSuggestions(
    context: SQLContext,
    schema: DatabaseSchema,
    position: Position,
    range: any
  ): languages.CompletionItem[] {
    const suggestions: languages.CompletionItem[] = []
    const processedColumns = new Set<string>()
    const cursorRange = {
      startLineNumber: position.lineNumber,
      startColumn: position.column,
      endLineNumber: position.lineNumber,
      endColumn: position.column
    }

    context.availableTables.forEach((tableName) => {
      const displayName = this.getTableDisplayName(tableName)
      const formattedTable = displayName
        .split('.')
        .map((part) => this.formatIdentifier(part))
        .join('.')

      this.findTable(schema, tableName)?.columns.forEach((column) => {
        if (!processedColumns.has(column.name)) {
          processedColumns.add(column.name)
          suggestions.push({
            label: column.name,
            kind: this.monaco.languages.CompletionItemKind.Field,
            insertText: this.formatIdentifier(column.name),
            detail: `${column.type}${column.nullable ? ' (nullable)' : ' NOT NULL'}`,
            documentation: `Column from ${displayName}`,
            sortText: '4' + column.name,
            range
          })
        }

        const qualifiedName = `${displayName}.${column.name}`
        suggestions.push({
          label: qualifiedName,
          kind: this.monaco.languages.CompletionItemKind.Field,
          insertText: `${formattedTable}.${this.formatIdentifier(column.name)}`,
          detail: column.type,
          documentation: 'Fully qualified column name',
          sortText: '5' + qualifiedName,
          range: cursorRange
        })
      })
    })

    context.tableAliases.forEach((tableName, alias) => {
      if (alias === tableName) return

      this.findTable(schema, tableName)?.columns.forEach((column) => {
        const aliasedName = `${alias}.${column.name}`
        suggestions.push({
          label: aliasedName,
          kind: this.monaco.languages.CompletionItemKind.Field,
          insertText: `${this.formatIdentifier(alias)}.${this.formatIdentifier(column.name)}`,
          detail: column.type,
          documentation: `Column from ${this.getTableDisplayName(tableName)} (aliased as ${alias})`,
          sortText: '6' + aliasedName,
          range
        })
      })
    })

    return suggestions
  }

  protected getFunctionSuggestions(
    _context: SQLContext,
    _schema: DatabaseSchema,
    _position: Position,
    range: any
  ): languages.CompletionItem[] {
    const functions = [
      { name: 'COUNT', signature: 'COUNT(expression)', description: 'Returns the number of rows' },
      { name: 'SUM', signature: 'SUM(expression)', description: 'Returns the sum of values' },
      { name: 'AVG', signature: 'AVG(expression)', description: 'Returns the average value' },
      { name: 'MIN', signature: 'MIN(expression)', description: 'Returns the minimum value' },
      { name: 'MAX', signature: 'MAX(expression)', description: 'Returns the maximum value' },
      {
        name: 'COALESCE',
        signature: 'COALESCE(value1, value2, ...)',
        description: 'Returns the first non-null value'
      },
      {
        name: 'CAST',
        signature: 'CAST(expression AS type)',
        description: 'Converts a value to a different data type'
      },
      ...this.getDatabaseSpecificFunctions().map((f) => ({
        name: f,
        signature: `${f}()`,
        description: `Database-specific function: ${f}`
      }))
    ]

    return functions.map((func) => ({
      label: func.name,
      kind: this.monaco.languages.CompletionItemKind.Function,
      insertText: func.signature,
      detail: 'SQL Function',
      documentation: func.description,
      sortText: '3' + func.name,
      range
    }))
  }

  protected getGeneralSuggestions(
    context: SQLContext,
    schema: DatabaseSchema,
    position: Position,
    range: any
  ): languages.CompletionItem[] {
    const suggestions: languages.CompletionItem[] = []

    suggestions.push(...this.getKeywordSuggestions(context, schema, position, range))
    suggestions.push(...this.getTableSuggestions(context, schema, position, range))
    suggestions.push(...this.getFunctionSuggestions(context, schema, position, range))

    return suggestions
  }

  protected sortAndFilterSuggestions(
    suggestions: languages.CompletionItem[],
    context: SQLContext
  ): languages.CompletionItem[] {
    const seen = new Set<string>()
    const unique = suggestions.filter((s) => {
      const label = this.getLabelText(s)
      if (seen.has(label)) return false
      seen.add(label)
      return true
    })

    if (context.currentWord) {
      return unique.filter((s) =>
        this.getLabelText(s).toLowerCase().startsWith(context.currentWord.toLowerCase())
      )
    }

    return unique.sort((a, b) => {
      const sortA = a.sortText || this.getLabelText(a)
      const sortB = b.sortText || this.getLabelText(b)
      return sortA.localeCompare(sortB)
    })
  }

  private getLabelText(item: languages.CompletionItem): string {
    return typeof item.label === 'string' ? item.label : item.label.label
  }

  dispose() {
    this.schemaCache.dispose()
  }
}
