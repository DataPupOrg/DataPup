import { BaseDatabaseManager } from './base'
import { errorMessage } from './errors'
import { QueryQueue } from './queryQueue'
import {
  DatabaseConfig,
  ConnectionResult,
  QueryResult,
  DatabaseCapabilities,
  TableSchema,
  ColumnSchema,
  TableQueryOptions,
  TableFilter,
  TransactionHandle,
  BulkOperation,
  BulkOperationResult,
  DatabasesResult,
  TablesResult,
  TableColumnsResult,
  TableSchemaResult,
  OverviewQueries
} from './interface'

interface MySQLConfig {
  host: string
  port: number
  database: string
  username: string
  password: string
  ssl?: boolean
  timeout?: number
  readonly?: boolean
}

interface MySQLConnection {
  id: string
  config: MySQLConfig
  client: any // mysql2.Connection instance
  isConnected: boolean
  lastUsed: Date
  queue: QueryQueue
}

class MySQLManager extends BaseDatabaseManager {
  protected connections: Map<string, MySQLConnection> = new Map()

  async connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult> {
    try {
      // Check if connection already exists
      if (this.connections.has(connectionId)) {
        const existing = this.connections.get(connectionId)!
        if (existing.isConnected) {
          return { success: true, message: 'Already connected to MySQL' }
        }
      }

      // Import mysql2 dynamically
      const mysql = await import('mysql2/promise')

      // Create MySQL connection configuration
      const connectionConfig: any = {
        host: config.host,
        port: config.port || 3306,
        database: config.database,
        user: config.username,
        password: config.password,
        connectTimeout: config.timeout || 30000,
        charset: 'utf8mb4'
      }

      // Handle SSL configuration
      if (config.ssl || config.secure) {
        connectionConfig.ssl = config.allowSelfSigned
          ? { rejectUnauthorized: false }
          : { rejectUnauthorized: true, verifyIdentity: true }
      }

      // Create connection
      const client = await mysql.createConnection(connectionConfig)

      // Test connection with a simple query
      await client.execute('SELECT 1')

      // The server also rejects writes that a query prefix check cannot detect
      if (config.readonly) {
        await client.query('SET SESSION TRANSACTION READ ONLY')
      }

      // Store connection
      const connection: MySQLConnection = {
        id: connectionId,
        config: {
          host: config.host,
          port: connectionConfig.port,
          database: config.database,
          username: config.username,
          password: config.password,
          readonly: config.readonly
        },
        client,
        isConnected: true,
        lastUsed: new Date(),
        queue: new QueryQueue(async () => {
          const canceller = await mysql.createConnection(connectionConfig)
          try {
            await canceller.query(`KILL QUERY ${client.threadId}`)
          } finally {
            await canceller.end()
          }
        })
      }

      this.connections.set(connectionId, connection)
      if (config.readonly) {
        this.readonlyConnections.add(connectionId)
      }

      return {
        success: true,
        message: `Connected to MySQL database: ${config.database}`
      }
    } catch (error) {
      return {
        success: false,
        message: `Failed to connect to MySQL: ${errorMessage(error)}`,
        error: errorMessage(error)
      }
    }
  }

  async disconnect(connectionId: string): Promise<{ success: boolean; message: string }> {
    const connection = this.connections.get(connectionId)
    if (connection && connection.client) {
      try {
        await connection.client.end()
        connection.isConnected = false
        this.connections.delete(connectionId)
        this.readonlyConnections.delete(connectionId)
        return { success: true, message: 'Disconnected from MySQL' }
      } catch (error: any) {
        console.error('Error disconnecting from MySQL:', error)
        return { success: false, message: `Failed to disconnect: ${error.message}` }
      }
    }
    return { success: true, message: 'No active connection to disconnect' }
  }

  isConnected(connectionId: string): boolean {
    const connection = this.connections.get(connectionId)
    return connection?.isConnected || false
  }

  getCapabilities(): DatabaseCapabilities {
    return {
      supportsTransactions: true,
      supportsBatchOperations: true,
      supportsReturning: false, // MySQL doesn't support RETURNING clause
      supportsUpsert: true,
      supportsSchemas: false, // MySQL uses databases instead of schemas
      requiresPrimaryKey: false,
      defaultSchema: undefined
    }
  }

  protected escapeIdentifier(identifier: string): string {
    return `\`${identifier.replace(/`/g, '``')}\``
  }

  protected escapeValue(value: any): string {
    if (value === null || value === undefined) {
      return 'NULL'
    }
    if (typeof value === 'string') {
      return this.quoteString(value)
    }
    if (typeof value === 'number') {
      return value.toString()
    }
    if (typeof value === 'boolean') {
      return value ? '1' : '0'
    }
    if (value instanceof Date) {
      return `'${value.toISOString().slice(0, 19).replace('T', ' ')}'`
    }
    if (Array.isArray(value)) {
      return `(${value.map((v) => this.escapeValue(v)).join(', ')})`
    }
    return this.quoteString(String(value))
  }

  // MySQL treats backslash as an escape character inside string literals
  protected quoteString(value: string): string {
    return super.quoteString(value.replace(/\\/g, '\\\\'))
  }

  async query(connectionId: string, sql: string, queryId?: string): Promise<QueryResult> {
    const connection = this.connections.get(connectionId)
    if (!connection || !connection.isConnected) {
      return {
        success: false,
        message: 'Not connected to MySQL database'
      }
    }

    try {
      const validation = this.validateReadOnlyQuery(connectionId, sql)
      if (!validation.valid) {
        return {
          success: false,
          message: validation.error || 'Query not allowed',
          error: validation.error
        }
      }

      connection.lastUsed = new Date()

      // Execute query
      const [rows] = await connection.queue.run<any>(() => connection.client.execute(sql), queryId)

      // Determine query type
      const queryType = this.detectQueryType(sql)

      return {
        success: true,
        data: Array.isArray(rows) ? rows : [rows],
        message: `Query executed successfully`,
        queryType,
        affectedRows: (rows as any).affectedRows || 0,
        totalRows: Array.isArray(rows) ? rows.length : 1
      }
    } catch (error: any) {
      return {
        success: false,
        message: `Query failed: ${error.message}`,
        error: error.message
      }
    }
  }

  async cancelQuery(
    connectionId: string,
    queryId: string
  ): Promise<{ success: boolean; message: string }> {
    const cancelled = await this.connections.get(connectionId)?.queue.cancel(queryId)
    return cancelled
      ? { success: true, message: 'Query cancelled' }
      : { success: false, message: 'The query is no longer running' }
  }

  async getDatabases(connectionId: string): Promise<DatabasesResult> {
    try {
      const result = await this.query(connectionId, 'SHOW DATABASES')
      if (result.success && result.data) {
        const databases = result.data
          .map((row: any) => row.Database || row.database)
          .filter(
            (db: string) =>
              !['information_schema', 'performance_schema', 'mysql', 'sys'].includes(db)
          )
        return { success: true, databases, message: `Found ${databases.length} databases` }
      }
      return { success: false, message: 'Failed to get databases' }
    } catch (error: any) {
      return { success: false, message: `Error getting databases: ${error.message}` }
    }
  }

  async getTables(connectionId: string, database?: string): Promise<TablesResult> {
    try {
      const dbName = database || 'information_schema'
      const result = await this.query(
        connectionId,
        `SHOW TABLES FROM ${this.escapeIdentifier(dbName)}`
      )
      if (result.success && result.data) {
        const tables = result.data.map((row: any) => {
          const key = Object.keys(row)[0]
          return row[key]
        })
        return { success: true, tables, message: `Found ${tables.length} tables` }
      }
      return { success: false, message: 'Failed to get tables' }
    } catch (error: any) {
      return { success: false, message: `Error getting tables: ${error.message}` }
    }
  }

  async getTableSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableColumnsResult> {
    try {
      const dbName = database || 'information_schema'
      const result = await this.query(
        connectionId,
        `DESCRIBE ${this.escapeIdentifier(dbName)}.${this.escapeIdentifier(tableName)}`
      )
      if (result.success && result.data) {
        const schema = result.data.map((row: any) => ({
          name: row.Field,
          type: row.Type,
          nullable: row.Null === 'YES',
          default: row.Default,
          isPrimaryKey: row.Key === 'PRI',
          isUnique: row.Key === 'UNI'
        }))
        return { success: true, schema, message: `Found ${schema.length} columns` }
      }
      return { success: false, message: 'Failed to get table schema' }
    } catch (error: any) {
      return { success: false, message: `Error getting table schema: ${error.message}` }
    }
  }

  protected overviewQueries(connectionId: string, database?: string): OverviewQueries {
    const name = database || this.connections.get(connectionId)?.config.database
    const schema = name ? this.quoteString(name) : 'DATABASE()'
    return {
      columns: `SELECT TABLE_NAME AS table_name,
         COLUMN_NAME AS column_name,
         COLUMN_TYPE AS column_type,
         COLUMN_KEY = 'PRI' AS is_primary_key
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ${schema}
       ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      references: `SELECT TABLE_NAME AS table_name,
         COLUMN_NAME AS column_name,
         REFERENCED_TABLE_NAME AS target_table,
         REFERENCED_COLUMN_NAME AS target_column
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ${schema} AND REFERENCED_TABLE_NAME IS NOT NULL`
    }
  }

  async getTableFullSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableSchemaResult> {
    try {
      const schemaResult = await this.getTableSchema(connectionId, tableName, database)
      if (!schemaResult.success || !schemaResult.schema) {
        return { success: false, message: schemaResult.message }
      }

      const columns: ColumnSchema[] = schemaResult.schema.map((col: any) => ({
        name: col.name,
        type: col.type,
        nullable: col.nullable,
        default: col.default,
        isPrimaryKey: col.isPrimaryKey,
        isUnique: col.isUnique
      }))

      const primaryKeys = columns.filter((col) => col.isPrimaryKey).map((col) => col.name)
      const uniqueKeys = columns.filter((col) => col.isUnique).map((col) => [col.name])

      const tableSchema: TableSchema = {
        columns,
        primaryKeys,
        uniqueKeys
      }

      return { success: true, schema: tableSchema, message: `Found ${columns.length} columns` }
    } catch (error: any) {
      return { success: false, message: `Error getting full table schema: ${error.message}` }
    }
  }

  async queryTable(
    connectionId: string,
    options: TableQueryOptions,
    sessionId?: string
  ): Promise<QueryResult> {
    try {
      const { database, table, filters = [], orderBy = [], limit, offset, skipTotal } = options

      const name = this.escapeIdentifier(table)
      let fromClause = `FROM ${database ? `${this.escapeIdentifier(database)}.${name}` : name}`

      // Add WHERE clause if filters are provided
      if (filters.length > 0) {
        const whereConditions = filters
          .map((filter) => this.buildWhereClause(filter))
          .filter(Boolean)
        if (whereConditions.length > 0) {
          fromClause += ` WHERE ${whereConditions.join(' AND ')}`
        }
      }

      let sql = `SELECT * ${fromClause}`

      // Add ORDER BY clause if specified
      if (orderBy.length > 0) {
        const orderClauses = orderBy.map(
          (order) => `${this.escapeIdentifier(order.column)} ${order.direction.toUpperCase()}`
        )
        sql += ` ORDER BY ${orderClauses.join(', ')}`
      }

      // Add LIMIT and OFFSET
      if (limit) {
        sql += ` LIMIT ${limit}`
        if (offset) {
          sql += ` OFFSET ${offset}`
        }
      }

      const result = await this.query(connectionId, sql, sessionId)

      if (result.success && limit && !skipTotal) {
        const count = await this.query(connectionId, `SELECT COUNT(*) AS total ${fromClause}`)
        if (count.success && count.data?.[0]) {
          result.totalRows = Number(count.data[0].total)
          result.hasMore = (offset || 0) + (result.data?.length || 0) < result.totalRows
        }
      }

      return result
    } catch (error: any) {
      return {
        success: false,
        message: `Failed to query table: ${error.message}`,
        error: error.message
      }
    }
  }

  protected buildWhereClause(filter: TableFilter): string {
    const column = this.escapeIdentifier(filter.column)
    const operator = filter.operator
    const value = filter.value

    switch (operator) {
      case '=':
      case '!=':
      case '>':
      case '<':
      case '>=':
      case '<=':
        return `${column} ${operator} ${this.escapeValue(value)}`
      case 'LIKE':
      case 'NOT LIKE':
        return `${column} ${operator} ${this.escapeValue(value)}`
      case 'IN':
      case 'NOT IN':
        if (Array.isArray(value)) {
          return `${column} ${operator} ${this.escapeValue(value)}`
        }
        return `${column} ${operator} (${this.escapeValue(value)})`
      case 'IS NULL':
        return `${column} IS NULL`
      case 'IS NOT NULL':
        return `${column} IS NOT NULL`
      case 'BETWEEN':
      case 'NOT BETWEEN':
        if (Array.isArray(value) && value.length === 2) {
          return `${column} ${operator} ${this.escapeValue(value[0])} AND ${this.escapeValue(value[1])}`
        }
        return ''
      default:
        return `${column} = ${this.escapeValue(value)}`
    }
  }

  async cleanup(): Promise<void> {
    const disconnectPromises = Array.from(this.connections.keys()).map((id) => this.disconnect(id))
    await Promise.all(disconnectPromises)
    this.connections.clear()
    this.readonlyConnections.clear()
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
      type: 'mysql'
    }
  }

  async beginTransaction(connectionId: string): Promise<TransactionHandle> {
    const connection = this.connections.get(connectionId)
    if (!connection || !connection.isConnected) {
      throw new Error('Not connected to MySQL database')
    }

    await connection.client.beginTransaction()
    return {
      id: connectionId,
      commit: async () => {
        await connection.client.commit()
      },
      rollback: async () => {
        await connection.client.rollback()
      }
    }
  }

  async executeBulkOperations(
    connectionId: string,
    operations: BulkOperation[]
  ): Promise<BulkOperationResult> {
    const connection = this.connections.get(connectionId)
    if (!connection || !connection.isConnected) {
      return { success: false, results: [], error: 'Not connected to MySQL database' }
    }
    if (this.isReadOnly(connectionId)) {
      return {
        success: false,
        results: [],
        error: 'Read-only connection: changes are not allowed'
      }
    }

    return connection.queue.run(() => this.runBulkOperations(connection.client, operations))
  }

  private async runBulkOperations(
    client: any,
    operations: BulkOperation[]
  ): Promise<BulkOperationResult> {
    const results: QueryResult[] = []

    try {
      await client.beginTransaction()

      for (const operation of operations) {
        try {
          const { sql, params } = this.buildBulkStatement(operation)
          const [result] = await client.execute(sql, params)
          results.push({
            success: true,
            message: `${operation.type} operation succeeded`,
            affectedRows: result.affectedRows
          })
        } catch (error: any) {
          results.push({
            success: false,
            message: `${operation.type} operation failed`,
            error: error.message
          })
        }
      }

      if (results.some((result) => !result.success)) {
        await client.rollback()
        return { success: false, results, error: 'Some operations failed' }
      }

      await client.commit()
      return { success: true, results }
    } catch (error: any) {
      await client.rollback()
      return { success: false, results, error: error.message }
    }
  }

  private buildBulkStatement(operation: BulkOperation): { sql: string; params: any[] } {
    const { type, database, data = {} } = operation
    const key = operation.primaryKey || operation.where || {}
    const table = database
      ? `${this.escapeIdentifier(database)}.${this.escapeIdentifier(operation.table)}`
      : this.escapeIdentifier(operation.table)

    if (type !== 'insert' && Object.keys(key).length === 0) {
      throw new Error(`Cannot ${type} rows in ${operation.table} without a key`)
    }

    const columns = Object.keys(data).map((column) => this.escapeIdentifier(column))
    const assignments = columns.map((column) => `${column} = ?`).join(', ')
    const conditions = Object.keys(key)
      .map((column) => `${this.escapeIdentifier(column)} = ?`)
      .join(' AND ')
    const dataParams = Object.values(data).map((value) => this.toParam(value))
    const keyParams = Object.values(key).map((value) => this.toParam(value))

    switch (type) {
      case 'insert':
        return {
          sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          params: dataParams
        }
      case 'update':
        return {
          sql: `UPDATE ${table} SET ${assignments} WHERE ${conditions}`,
          params: [...dataParams, ...keyParams]
        }
      case 'delete':
        return { sql: `DELETE FROM ${table} WHERE ${conditions}`, params: keyParams }
    }
  }

  // mysql2 rejects undefined and does not serialize objects for JSON columns
  private toParam(value: any): any {
    if (value === undefined) return null
    const isPlainValue =
      value === null || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)
    return isPlainValue ? value : JSON.stringify(value)
  }

  async getPrimaryKeys(connectionId: string, table: string, database?: string): Promise<string[]> {
    try {
      const schemaResult = await this.getTableSchema(connectionId, table, database)
      if (schemaResult.success && schemaResult.schema) {
        return schemaResult.schema
          .filter((col: any) => col.isPrimaryKey)
          .map((col: any) => col.name)
      }
      return []
    } catch (error) {
      console.error('Error getting primary keys:', error)
      return []
    }
  }
}

export { MySQLManager }
