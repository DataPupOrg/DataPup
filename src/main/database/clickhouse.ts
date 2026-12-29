import { Agent } from 'https'
import { BaseDatabaseManager } from './base'
import { errorMessage } from './errors'
import { parseExact } from './exactJson'
import {
  DatabaseConfig,
  ConnectionResult,
  QueryResult,
  QueryType,
  DatabaseCapabilities,
  TableSchema,
  ColumnSchema,
  TableQueryOptions,
  TableFilter,
  UpdateResult,
  DatabasesResult,
  TablesResult,
  TableColumnsResult,
  TableSchemaResult,
  OverviewQueries,
  OnRows
} from './interface'

interface ClickHouseConfig {
  host: string
  port: number
  database: string
  username: string
  password: string
  secure?: boolean
  timeout?: number
  readonly?: boolean
}

interface ClickHouseConnection {
  id: string
  config: ClickHouseConfig
  client: any // @clickhouse/client instance
  isConnected: boolean
  lastUsed: Date
}

class ClickHouseManager extends BaseDatabaseManager {
  protected connections: Map<string, ClickHouseConnection> = new Map()
  private activeQueries: Map<string, AbortController> = new Map() // Track active queries by queryId

  async connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult> {
    try {
      // Check if connection already exists
      if (this.connections.has(connectionId)) {
        const existing = this.connections.get(connectionId)!
        if (existing.isConnected) {
          return { success: true, message: 'Already connected to ClickHouse' }
        }
      }

      // Import createClient from @clickhouse/client dynamically
      const { createClient } = await import('@clickhouse/client')

      // Create ClickHouse client configuration
      const protocol = config.secure ? 'https' : 'http'
      const clientConfig = {
        url: `${protocol}://${config.host}:${config.port}`,
        username: config.username,
        password: config.password,
        database: config.database || undefined,
        request_timeout: config.timeout || 30000,
        keep_alive: { enabled: true },
        json: { parse: parseExact, stringify: JSON.stringify },
        http_agent:
          config.secure && config.allowSelfSigned
            ? new Agent({ keepAlive: true, rejectUnauthorized: false })
            : undefined
      }

      // Create and test the connection
      const client = createClient(clientConfig)

      // Test the connection by executing a simple query
      await client.query({ query: 'SELECT 1 as test' })

      // Store the connection
      const connection: ClickHouseConnection = {
        id: connectionId,
        config: {
          host: config.host,
          port: config.port,
          database: config.database,
          username: config.username,
          password: config.password,
          secure: config.secure,
          timeout: config.timeout,
          readonly: config.readonly
        },
        client,
        isConnected: true,
        lastUsed: new Date()
      }

      this.connections.set(connectionId, connection)

      // Track read-only connections
      if (config.readonly) {
        this.readonlyConnections.add(connectionId)
      }

      return {
        success: true,
        message: `Connected to ClickHouse at ${config.host}:${config.port}`
      }
    } catch (error) {
      console.error('ClickHouse connection error:', error)
      return {
        success: false,
        message: 'Failed to connect to ClickHouse',
        error: errorMessage(error)
      }
    }
  }

  async disconnect(connectionId: string): Promise<{ success: boolean; message: string }> {
    try {
      const connection = this.connections.get(connectionId)
      if (!connection) {
        return { success: false, message: 'Connection not found' }
      }

      if (connection.isConnected && connection.client) {
        // Close the ClickHouse connection
        await connection.client.close()
      }

      // Cancel any active queries for this connection
      for (const [queryId, controller] of this.activeQueries.entries()) {
        controller.abort()
        this.activeQueries.delete(queryId)
      }

      // Remove from connections map
      this.connections.delete(connectionId)
      this.readonlyConnections.delete(connectionId)

      return { success: true, message: 'Disconnected from ClickHouse' }
    } catch (error) {
      console.error('ClickHouse disconnection error:', error)
      return {
        success: false,
        message: 'Failed to disconnect from ClickHouse'
      }
    }
  }

  async query(connectionId: string, sql: string, sessionId?: string): Promise<QueryResult> {
    try {
      const connection = this.connections.get(connectionId)
      if (!connection || !connection.isConnected) {
        return this.createQueryResult(false, 'Not connected to ClickHouse. Please connect first.')
      }

      // Validate read-only queries
      const validation = this.validateReadOnlyQuery(connectionId, sql)
      if (!validation.valid) {
        return this.createQueryResult(false, validation.error || 'Query not allowed')
      }

      // Update last used timestamp
      connection.lastUsed = new Date()

      // Detect query type
      const queryType = this.detectQueryType(sql)
      const isDDL = queryType === QueryType.DDL
      const isDML = [QueryType.INSERT, QueryType.UPDATE, QueryType.DELETE].includes(queryType)

      if (isDDL || isDML) {
        // Use command() for DDL/DML queries that don't return data
        await connection.client.command({
          query: sql,
          query_id: sessionId || undefined
        })

        return this.createQueryResult(
          true,
          'Command executed successfully',
          [],
          undefined,
          queryType,
          isDML ? 1 : 0 // For DML, we don't get affected rows from ClickHouse easily
        )
      } else {
        // Use query() for SELECT and data-returning queries
        const abortController = new AbortController()

        // Store the abort controller if we have a sessionId
        if (sessionId) {
          this.activeQueries.set(sessionId, abortController)
        }

        const result = await connection.client.query({
          query: sql,
          query_id: sessionId || undefined,
          abort_signal: abortController.signal,
          // Level 2 blocks writes on the server but still lets the client send settings
          clickhouse_settings: this.isReadOnly(connectionId) ? { readonly: '2' } : undefined
        })

        // Convert result to plain JavaScript object for IPC serialization
        const rawData = await result.json()

        // Extract the actual data rows from the ClickHouse response
        let data = []
        if (rawData && typeof rawData === 'object') {
          if (rawData.data && Array.isArray(rawData.data)) {
            data = rawData.data
          } else if (Array.isArray(rawData)) {
            data = rawData
          }
        }

        // Clean up the abort controller
        if (sessionId) {
          this.activeQueries.delete(sessionId)
        }

        return this.createQueryResult(
          true,
          `Query executed successfully. Returned ${data.length} rows.`,
          data,
          undefined,
          queryType
        )
      }
    } catch (error) {
      // Clean up the abort controller on error
      if (sessionId) {
        this.activeQueries.delete(sessionId)
      }

      console.error('ClickHouse query error:', error)

      // Check if it was cancelled
      if (error instanceof Error && error.name === 'AbortError') {
        return this.createQueryResult(
          false,
          'Query was cancelled',
          undefined,
          'Query execution was cancelled by user'
        )
      }

      return this.createQueryResult(
        false,
        'Query execution failed',
        undefined,
        error instanceof Error ? error.message : 'Unknown error'
      )
    }
  }

  async cancelQuery(
    connectionId: string,
    queryId: string
  ): Promise<{ success: boolean; message: string }> {
    try {
      // First try to abort using the abort controller
      const abortController = this.activeQueries.get(queryId)
      if (abortController) {
        abortController.abort()
        this.activeQueries.delete(queryId)
      }

      // Also try to kill the query on the server side
      const connection = this.connections.get(connectionId)
      if (connection && connection.isConnected) {
        try {
          await connection.client.command({
            query: `KILL QUERY WHERE query_id = ${this.quoteString(queryId)}`
          })
        } catch {
          // Ignore errors from KILL QUERY as the query might have already finished
        }
      }

      return {
        success: true,
        message: 'Query cancellation requested'
      }
    } catch (error) {
      console.error('Error cancelling query:', error)
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to cancel query'
      }
    }
  }

  async queryTable(
    connectionId: string,
    options: TableQueryOptions,
    sessionId?: string
  ): Promise<QueryResult> {
    const { limit, offset, skipTotal } = options

    const result = await this.query(
      connectionId,
      this.tableSelect(connectionId, options),
      sessionId
    )

    // If successful and we have pagination, get the total count
    if (result.success && !skipTotal && (limit || offset)) {
      try {
        const countSql = `SELECT count() as total ${this.tableSource(options)}`
        const countResult = await this.query(connectionId, countSql)

        if (countResult.success && countResult.data && countResult.data[0]) {
          result.totalRows = Number(countResult.data[0].total)
          result.hasMore = (offset || 0) + (result.data?.length || 0) < result.totalRows
        }
      } catch (error) {
        // If count fails, continue without it
        console.warn('Failed to get total count:', error)
      }
    }

    return result
  }

  protected async streamRows(
    connectionId: string,
    sql: string,
    onRows: OnRows,
    queryId: string
  ): Promise<void> {
    const connection = this.connections.get(connectionId)
    if (!connection?.isConnected) throw new Error('Not connected to ClickHouse')

    const abortController = new AbortController()
    this.activeQueries.set(queryId, abortController)
    try {
      const result = await connection.client.query({
        query: sql,
        format: 'JSONEachRow',
        query_id: queryId,
        abort_signal: abortController.signal,
        clickhouse_settings: this.isReadOnly(connectionId) ? { readonly: '2' } : undefined
      })
      for await (const rows of result.stream()) {
        await onRows(rows.map((row: any) => row.json()))
      }
    } finally {
      // Frees the server when the export stops early
      abortController.abort()
      this.activeQueries.delete(queryId)
    }
  }

  private tableSource({ database, table, filters }: TableQueryOptions): string {
    let baseQuery = `FROM ${this.qualifyTable(table, database)}`

    // Add WHERE clause if filters exist
    if (filters && filters.length > 0) {
      const whereClauses = filters
        .map((filter) => this.buildClickHouseWhereClause(filter))
        .filter(Boolean)
      if (whereClauses.length > 0) {
        baseQuery += ` WHERE ${whereClauses.join(' AND ')}`
      }
    }

    return baseQuery
  }

  protected tableSelect(_connectionId: string, options: TableQueryOptions): string {
    const { orderBy, limit, offset } = options
    let sql = `SELECT * ${this.tableSource(options)}`

    // Add ORDER BY clause
    if (orderBy && orderBy.length > 0) {
      const orderClauses = orderBy.map(
        (o) => `${this.escapeIdentifier(o.column)} ${o.direction.toUpperCase()}`
      )
      sql += ` ORDER BY ${orderClauses.join(', ')}`
    }

    // Add LIMIT and OFFSET
    if (limit) {
      sql += ` LIMIT ${limit}`
    }
    if (offset) {
      sql += ` OFFSET ${offset}`
    }

    return sql
  }

  private buildClickHouseWhereClause(filter: TableFilter): string {
    const { operator, value } = filter
    const column = this.escapeIdentifier(filter.column)

    // Handle NULL operators
    if (operator === 'IS NULL' || operator === 'IS NOT NULL') {
      return `${column} ${operator}`
    }

    // Handle IN and NOT IN operators
    if ((operator === 'IN' || operator === 'NOT IN') && Array.isArray(value)) {
      const values = value.map((v) => this.escapeClickHouseValue(v)).join(', ')
      return `${column} ${operator} (${values})`
    }

    // Handle LIKE operators - ClickHouse is case-sensitive by default
    if (operator === 'LIKE' || operator === 'NOT LIKE') {
      return `${column} ${operator} ${this.escapeClickHouseValue(`%${value}%`)}`
    }

    // Handle BETWEEN operators
    if (operator === 'BETWEEN' || operator === 'NOT BETWEEN') {
      if (Array.isArray(value) && value.length === 2) {
        return `${column} ${operator} ${this.escapeClickHouseValue(value[0])} AND ${this.escapeClickHouseValue(value[1])}`
      }
      return ''
    }

    // Handle other operators
    if (value !== undefined && value !== null) {
      return `${column} ${operator} ${this.escapeClickHouseValue(value)}`
    }

    return ''
  }

  private escapeClickHouseValue(value: any): string {
    return typeof value === 'boolean' ? (value ? '1' : '0') : this.escapeValue(value)
  }

  private escapeIdentifier(identifier: string): string {
    return `\`${identifier.replace(/[\\`]/g, '\\$&')}\``
  }

  private qualifyTable(table: string, database?: string): string {
    const name = this.escapeIdentifier(table)
    return database ? `${this.escapeIdentifier(database)}.${name}` : name
  }

  // ClickHouse treats backslash as an escape character inside string literals
  protected quoteString(value: string): string {
    return super.quoteString(value.replace(/\\/g, '\\\\'))
  }

  async getDatabases(connectionId: string): Promise<DatabasesResult> {
    try {
      const result = await this.query(connectionId, 'SHOW DATABASES')
      if (result.success && result.data) {
        const databases = result.data.map((row: any) => row.name || row.database || row[0])
        return {
          success: true,
          databases,
          message: `Found ${databases.length} databases`
        }
      }
      return result
    } catch (error) {
      console.error('Error getting databases:', error)
      return {
        success: false,
        message: 'Failed to get databases'
      }
    }
  }

  async getTables(connectionId: string, database?: string): Promise<TablesResult> {
    try {
      const query = database ? `SHOW TABLES FROM ${this.escapeIdentifier(database)}` : 'SHOW TABLES'
      const result = await this.query(connectionId, query)

      if (result.success && result.data) {
        // ClickHouse returns different column names depending on the version
        const tables = result.data.map(
          (row: any) => row.name || row.table || row[0] || Object.values(row)[0]
        )

        return {
          success: true,
          tables,
          message: `Found ${tables.length} tables`
        }
      }
      return result
    } catch (error) {
      console.error('Error getting tables:', error)
      return {
        success: false,
        message: 'Failed to get tables'
      }
    }
  }

  async getTableSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableColumnsResult> {
    try {
      const fullTableName = this.qualifyTable(tableName, database)
      const result = await this.query(connectionId, `DESCRIBE ${fullTableName}`)
      if (result.success && result.data) {
        return {
          success: true,
          schema: result.data,
          message: `Retrieved schema for ${fullTableName}`
        }
      }
      return result
    } catch (error) {
      console.error('Error getting table schema:', error)
      return {
        success: false,
        message: 'Failed to get table schema'
      }
    }
  }

  protected overviewQueries(connectionId: string, database?: string): OverviewQueries {
    const name = database || this.getConnectionInfo(connectionId)?.database || 'default'
    return {
      columns: `SELECT table AS table_name,
         name AS column_name,
         type AS column_type,
         is_in_primary_key AS is_primary_key
       FROM system.columns
       WHERE database = ${this.quoteString(name)}
       ORDER BY table, position`
    }
  }

  isConnected(connectionId: string): boolean {
    const connection = this.connections.get(connectionId)
    return connection?.isConnected || false
  }

  getConnectionInfo(
    connectionId: string
  ): { host: string; port: number; database: string; type: string } | null {
    const connection = this.connections.get(connectionId)
    if (connection) {
      return {
        host: connection.config.host,
        port: connection.config.port,
        database: connection.config.database,
        type: 'clickhouse'
      }
    }
    return null
  }

  async updateRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    updates: Record<string, any>,
    database?: string
  ): Promise<UpdateResult> {
    // ClickHouse updates rows through an ALTER TABLE mutation
    const qualifiedTable = database ? `${database}.${table}` : table
    const setClauses = this.buildAssignments(updates).join(', ')
    const whereClauses = this.buildAssignments(primaryKey).join(' AND ')
    const result = await this.query(
      connectionId,
      `ALTER TABLE ${qualifiedTable} UPDATE ${setClauses} WHERE ${whereClauses}`
    )
    if (!result.success) return { ...result, affectedRows: 0 }

    return {
      ...this.createQueryResult(true, 'Row updated successfully', [], undefined, QueryType.UPDATE),
      affectedRows: 1
    }
  }

  getCapabilities(): DatabaseCapabilities {
    return {
      supportsTransactions: false, // ClickHouse has experimental support but requires ZooKeeper
      supportsBatchOperations: true,
      supportsReturning: false,
      supportsUpsert: true, // Via INSERT ... ON DUPLICATE KEY UPDATE
      supportsSchemas: true, // Databases in ClickHouse
      requiresPrimaryKey: false, // ClickHouse doesn't require primary keys
      defaultSchema: 'default'
    }
  }

  async supportsTransactions(connectionId: string): Promise<boolean> {
    try {
      // Check if experimental transactions are enabled
      const result = await this.query(
        connectionId,
        "SELECT value FROM system.settings WHERE name = 'allow_experimental_transactions'"
      )

      if (result.success && result.data && result.data.length > 0) {
        return result.data[0].value === '1' || result.data[0].value === 1
      }

      return false
    } catch {
      // If the query fails, transactions are not supported
      return false
    }
  }

  async getTableFullSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableSchemaResult> {
    try {
      // Get basic schema
      const schemaResult = await this.getTableSchema(connectionId, tableName, database)
      if (!schemaResult.success || !schemaResult.schema) {
        return {
          success: false,
          message: schemaResult.message || 'Failed to get table schema'
        }
      }

      // Get the current database if not specified
      const connectionInfo = this.getConnectionInfo(connectionId)
      const targetDatabase = database || connectionInfo?.database || 'default'

      // Query system tables for primary key information
      const pkQuery = `
        SELECT name
        FROM system.columns
        WHERE database = ${this.quoteString(targetDatabase)}
          AND table = ${this.quoteString(tableName)}
          AND is_in_primary_key = 1
        ORDER BY position
      `

      const pkResult = await this.query(connectionId, pkQuery)
      const primaryKeys =
        pkResult.success && pkResult.data ? pkResult.data.map((row) => row.name) : []

      // Convert schema to ColumnSchema format
      const columns: ColumnSchema[] = schemaResult.schema.map((col: any) => ({
        name: col.name || col.field || col[0],
        type: col.type || col[1],
        nullable: col.nullable !== false, // ClickHouse columns are nullable by default unless specified
        default: col.default_expression || col.default || col[3] || undefined,
        isPrimaryKey: primaryKeys.includes(col.name || col.field || col[0]),
        isUnique: false // ClickHouse doesn't have unique constraints
      }))

      const tableSchema: TableSchema = {
        columns,
        primaryKeys,
        uniqueKeys: [] // ClickHouse doesn't support unique constraints
      }

      return {
        success: true,
        schema: tableSchema,
        message: 'Table schema retrieved successfully'
      }
    } catch (error) {
      console.error('Error getting full table schema:', error)
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to get table schema'
      }
    }
  }

  // Clean up all connections
  async cleanup(): Promise<void> {
    const disconnectPromises = Array.from(this.connections.keys()).map((id) => this.disconnect(id))
    await Promise.allSettled(disconnectPromises)
  }
}

export { ClickHouseManager }
export type { ClickHouseConfig, ClickHouseConnection }
