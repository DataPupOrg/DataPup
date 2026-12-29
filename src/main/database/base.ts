import {
  DatabaseManagerInterface,
  DatabaseConfig,
  ConnectionResult,
  QueryResult,
  QueryType,
  InsertResult,
  UpdateResult,
  DeleteResult,
  DatabaseCapabilities,
  TransactionHandle,
  BulkOperation,
  BulkOperationResult,
  TableQueryOptions,
  OnRows,
  TableFilter,
  DatabasesResult,
  TablesResult,
  TableColumnsResult,
  TableSchemaResult,
  TableOverview,
  SchemaOverviewResult,
  OverviewQueries
} from './interface'

/** The table view sends '' for cells left blank. Leaving them out applies column defaults. */
export function filledIn(row: Record<string, any>): [string, any][] {
  return Object.entries(row).filter(([, value]) => value !== '' && value !== undefined)
}

const NUMBERS_AND_STRINGS = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

/** Stays text when a JavaScript number would round one of its numbers, so an edit can't save that. */
export function parseJson(text: string | null): any {
  if (text === null) return null
  const isRounded = (text.match(NUMBERS_AND_STRINGS) ?? []).some(
    (token) =>
      !token.startsWith('"') &&
      token.replace(/\D/g, '').length > 15 &&
      String(Number(token)) !== token
  )
  return isRounded ? text : JSON.parse(text)
}

export abstract class BaseDatabaseManager implements DatabaseManagerInterface {
  protected connections: Map<string, any> = new Map()
  protected readonlyConnections: Set<string> = new Set()

  abstract connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult>
  abstract disconnect(connectionId: string): Promise<{ success: boolean; message: string }>
  abstract getCapabilities(): DatabaseCapabilities

  isConnected(connectionId: string): boolean {
    return this.connections.has(connectionId)
  }

  isReadOnly(connectionId: string): boolean {
    return this.readonlyConnections.has(connectionId)
  }

  protected detectQueryType(sql: string): QueryType {
    const trimmedSql = sql.trim().toUpperCase()

    if (trimmedSql.startsWith('SELECT') || trimmedSql.startsWith('WITH')) {
      return QueryType.SELECT
    } else if (trimmedSql.startsWith('INSERT')) {
      return QueryType.INSERT
    } else if (trimmedSql.startsWith('UPDATE')) {
      return QueryType.UPDATE
    } else if (trimmedSql.startsWith('DELETE')) {
      return QueryType.DELETE
    } else if (trimmedSql.match(/^(CREATE|DROP|ALTER|TRUNCATE|RENAME|COMMENT)\s/)) {
      return QueryType.DDL
    } else if (trimmedSql.match(/^(SHOW|DESCRIBE|DESC|EXPLAIN)\s/)) {
      return QueryType.SYSTEM
    }

    return QueryType.OTHER
  }

  protected validateReadOnlyQuery(
    connectionId: string,
    sql: string
  ): { valid: boolean; error?: string } {
    const error = this.isReadOnly(connectionId) ? this.readOnlyError(sql) : undefined
    return error ? { valid: false, error } : { valid: true }
  }

  private readOnlyError(sql: string): string | undefined {
    const queryType = this.detectQueryType(sql)
    return [QueryType.SELECT, QueryType.SYSTEM].includes(queryType)
      ? undefined
      : `Read-only connection: ${queryType} queries are not allowed`
  }

  protected createQueryResult(
    success: boolean,
    message: string,
    data?: any[],
    error?: string,
    queryType?: QueryType,
    affectedRows?: number
  ): QueryResult {
    const isDDL = queryType === QueryType.DDL
    const isDML = [QueryType.INSERT, QueryType.UPDATE, QueryType.DELETE].includes(
      queryType || QueryType.OTHER
    )

    return {
      success,
      message,
      data,
      error,
      queryType,
      affectedRows,
      isDDL,
      isDML
    }
  }

  abstract query(connectionId: string, sql: string, sessionId?: string): Promise<QueryResult>

  /** Runs a read even when the connection allows writes. */
  async queryReadOnly(connectionId: string, sql: string): Promise<QueryResult> {
    const error = this.readOnlyError(sql)
    return error ? { success: false, message: error, error } : this.query(connectionId, sql)
  }

  async cancelQuery(
    _connectionId: string,
    _queryId: string
  ): Promise<{ success: boolean; message: string }> {
    return {
      success: false,
      message: 'Query cancellation not supported by this database'
    }
  }

  async queryTable(
    connectionId: string,
    options: TableQueryOptions,
    sessionId?: string
  ): Promise<QueryResult> {
    // Default implementation - build a basic SQL query
    // This can be overridden by specific database implementations
    const { database, table, filters, orderBy, limit, offset } = options

    // Escape identifiers (basic implementation - should be overridden)
    const qualifiedTable = database ? `"${database}"."${table}"` : `"${table}"`

    let sql = `SELECT * FROM ${qualifiedTable}`

    // Add WHERE clause if filters exist
    if (filters && filters.length > 0) {
      const whereClauses = filters.map((filter) => this.buildWhereClause(filter)).filter(Boolean)
      if (whereClauses.length > 0) {
        sql += ` WHERE ${whereClauses.join(' AND ')}`
      }
    }

    // Add ORDER BY clause
    if (orderBy && orderBy.length > 0) {
      const orderClauses = orderBy.map((o) => `"${o.column}" ${o.direction.toUpperCase()}`)
      sql += ` ORDER BY ${orderClauses.join(', ')}`
    }

    // Add LIMIT and OFFSET
    if (limit) {
      sql += ` LIMIT ${limit}`
    }
    if (offset) {
      sql += ` OFFSET ${offset}`
    }

    return this.query(connectionId, sql, sessionId)
  }

  /** The SELECT behind queryTable. */
  protected abstract tableSelect(connectionId: string, options: TableQueryOptions): string

  protected abstract streamRows(
    connectionId: string,
    sql: string,
    onRows: OnRows,
    queryId: string
  ): Promise<void>

  async streamTable(
    connectionId: string,
    options: TableQueryOptions,
    onRows: OnRows,
    queryId: string
  ): Promise<void> {
    await this.streamRows(connectionId, this.tableSelect(connectionId, options), onRows, queryId)
  }

  async streamQuery(
    connectionId: string,
    sql: string,
    onRows: OnRows,
    queryId: string
  ): Promise<void> {
    const error = this.readOnlyError(sql)
    if (error) throw new Error(error)
    await this.streamRows(connectionId, sql, onRows, queryId)
  }

  protected buildWhereClause(filter: TableFilter): string {
    const { column, operator, value } = filter

    // Handle NULL operators
    if (operator === 'IS NULL' || operator === 'IS NOT NULL') {
      return `"${column}" ${operator}`
    }

    // Handle IN and NOT IN operators
    if ((operator === 'IN' || operator === 'NOT IN') && Array.isArray(value)) {
      const values = value.map((v) => this.escapeValue(v)).join(', ')
      return `"${column}" ${operator} (${values})`
    }

    // Handle LIKE operators
    if (operator === 'LIKE' || operator === 'NOT LIKE') {
      return `"${column}" ${operator} ${this.escapeValue(`%${value}%`)}`
    }

    // Handle BETWEEN operators
    if (operator === 'BETWEEN' || operator === 'NOT BETWEEN') {
      if (Array.isArray(value) && value.length === 2) {
        return `"${column}" ${operator} ${this.escapeValue(value[0])} AND ${this.escapeValue(value[1])}`
      }
      return ''
    }

    // Handle other operators
    if (value !== undefined && value !== null) {
      return `"${column}" ${operator} ${this.escapeValue(value)}`
    }

    return ''
  }

  protected escapeValue(value: any): string {
    if (value === null || value === undefined) return 'NULL'
    if (typeof value === 'string') return this.quoteString(value)
    if (typeof value === 'number') return value.toString()
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
    if (value instanceof Date) return `'${value.toISOString()}'`
    return this.quoteString(String(value))
  }

  protected quoteString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`
  }

  // Row edits treat an empty cell as NULL and store objects as JSON
  protected escapeRowValue(value: any): string {
    if (value === null || value === undefined || value === '') return 'NULL'
    if (typeof value === 'string') return this.quoteString(value)
    if (typeof value === 'object') return this.quoteString(JSON.stringify(value))
    if (typeof value === 'boolean') return value ? '1' : '0'
    return String(value)
  }

  protected buildAssignments(values: Record<string, any>): string[] {
    return Object.entries(values).map(([col, val]) => `${col} = ${this.escapeRowValue(val)}`)
  }

  async insertRow(
    connectionId: string,
    table: string,
    data: Record<string, any>,
    database?: string
  ): Promise<InsertResult> {
    const qualifiedTable = database ? `${database}.${table}` : table
    const values = Object.values(data).map((value) => this.escapeRowValue(value))
    const sql = `INSERT INTO ${qualifiedTable} (${Object.keys(data).join(', ')}) VALUES (${values.join(', ')})`

    const result = await this.query(connectionId, sql)
    return result as InsertResult
  }

  async updateRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    updates: Record<string, any>,
    database?: string
  ): Promise<UpdateResult> {
    const setClauses = this.buildAssignments(updates)
    const whereClauses = this.buildAssignments(primaryKey)
    const qualifiedTable = database ? `${database}.${table}` : table
    const sql = `UPDATE ${qualifiedTable} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')}`

    const result = await this.query(connectionId, sql)
    return result as UpdateResult
  }

  async deleteRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    database?: string
  ): Promise<DeleteResult> {
    const whereClauses = this.buildAssignments(primaryKey)
    const qualifiedTable = database ? `${database}.${table}` : table
    const sql = `DELETE FROM ${qualifiedTable} WHERE ${whereClauses.join(' AND ')}`

    const result = await this.query(connectionId, sql)
    return result as DeleteResult
  }

  abstract getDatabases(connectionId: string): Promise<DatabasesResult>

  abstract getTables(connectionId: string, database?: string): Promise<TablesResult>

  abstract getTableSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableColumnsResult>

  abstract getTableFullSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableSchemaResult>

  protected abstract overviewQueries(connectionId: string, database?: string): OverviewQueries

  /** Every table with its columns and foreign keys, in at most two queries. */
  async getSchemaOverview(connectionId: string, database?: string): Promise<SchemaOverviewResult> {
    const queries = this.overviewQueries(connectionId, database)
    const columns = await this.query(connectionId, queries.columns)
    if (!columns.success) return { success: false, message: columns.message, error: columns.error }

    const tables = new Map<string, TableOverview>()
    for (const row of columns.data ?? []) {
      const table: TableOverview = tables.get(row.table_name) ?? {
        name: row.table_name,
        columns: [],
        references: []
      }
      table.columns.push({
        name: row.column_name,
        type: row.column_type,
        isPrimaryKey: Boolean(row.is_primary_key)
      })
      tables.set(row.table_name, table)
    }

    // Tables are still useful without their foreign keys
    const references = queries.references && (await this.query(connectionId, queries.references))
    for (const row of (references && references.data) || []) {
      tables.get(row.table_name)?.references.push({
        column: row.column_name,
        table: row.target_table,
        targetColumn: row.target_column ?? undefined
      })
    }
    return { success: true, tables: [...tables.values()], message: `Found ${tables.size} tables` }
  }

  getConnectionInfo(
    connectionId: string
  ): { host: string; port: number; database: string; type: string } | null {
    const connection = this.connections.get(connectionId)
    if (!connection) return null

    return {
      host: connection.config.host,
      port: connection.config.port,
      database: connection.config.database,
      type: connection.config.type
    }
  }

  getAllConnections(): string[] {
    return Array.from(this.connections.keys())
  }

  async supportsTransactions(_connectionId: string): Promise<boolean> {
    return this.getCapabilities().supportsTransactions
  }

  async beginTransaction(_connectionId: string): Promise<TransactionHandle> {
    throw new Error('Transactions not supported by this database')
  }

  async executeBulkOperations(
    connectionId: string,
    operations: BulkOperation[]
  ): Promise<BulkOperationResult> {
    if (!(await this.supportsTransactions(connectionId))) {
      return this.executeWithoutTransaction(connectionId, operations)
    }

    try {
      const begin = await this.query(connectionId, 'BEGIN TRANSACTION')
      if (!begin.success) {
        return this.executeWithoutTransaction(connectionId, operations)
      }

      const results: QueryResult[] = []
      for (const operation of operations) {
        const result = await this.executeOperation(connectionId, operation)
        results.push(result)
        if (!result.success) {
          await this.query(connectionId, 'ROLLBACK')
          return { success: false, results, error: 'Transaction rolled back due to errors' }
        }
      }

      const commit = await this.query(connectionId, 'COMMIT')
      if (!commit.success) {
        return { success: false, results: [commit], error: commit.error || commit.message }
      }
      return { success: true, results }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return {
        success: false,
        results: [{ success: false, message: 'Transaction failed', error: message }],
        error: message
      }
    }
  }

  private async executeOperation(
    connectionId: string,
    operation: BulkOperation
  ): Promise<QueryResult> {
    const { type, table, data = {}, database } = operation
    const key = operation.primaryKey || operation.where || {}

    try {
      switch (type) {
        case 'insert':
          return await this.insertRow(connectionId, table, data, database)
        case 'update':
          return await this.updateRow(connectionId, table, key, data, database)
        case 'delete':
          return await this.deleteRow(connectionId, table, key, database)
      }
    } catch (error) {
      return {
        success: false,
        message: `${type} operation failed`,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  private async executeWithoutTransaction(
    connectionId: string,
    operations: BulkOperation[]
  ): Promise<BulkOperationResult> {
    const results: QueryResult[] = []
    for (const operation of operations) {
      results.push(await this.executeOperation(connectionId, operation))
    }

    return {
      success: results.every((r) => r.success),
      results,
      warning: 'Operations executed without transaction support'
    }
  }

  async getPrimaryKeys(connectionId: string, table: string, database?: string): Promise<string[]> {
    const tableSchema = await this.getTableFullSchema(connectionId, table, database)
    if (tableSchema.success && tableSchema.schema) {
      return tableSchema.schema.primaryKeys
    }
    return []
  }

  abstract cleanup(): Promise<void>
}
