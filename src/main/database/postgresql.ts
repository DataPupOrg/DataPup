import { BaseDatabaseManager, filledIn, parseJson } from './base'
import { errorMessage } from './errors'
import { QueryQueue } from './queryQueue'
import {
  DatabaseConfig,
  ConnectionResult,
  QueryResult,
  DatabaseCapabilities,
  QueryType,
  TableSchema,
  ColumnSchema,
  TableQueryOptions,
  TableFilter,
  InsertResult,
  UpdateResult,
  DeleteResult,
  DatabasesResult,
  TablesResult,
  TableColumnsResult,
  TableSchemaResult,
  OverviewQueries,
  OnRows,
  BATCH_SIZE
} from './interface'

interface PostgreSQLConfig {
  host: string
  port: number
  database: string
  username: string
  password: string
  ssl?: boolean
  timeout?: number
  readonly?: boolean
}

interface PostgreSQLConnection {
  id: string
  config: PostgreSQLConfig
  client: any // pg.Client instance
  isConnected: boolean
  lastUsed: Date
  /** Keeps other queries out of a transaction that is still open. */
  queue: QueryQueue
}

// Date, timestamp, interval, point and circle types. As JavaScript values they lose
// precision or shift with the time zone, so they are kept as the server wrote them.
const TEXT_TYPES = new Set([1082, 1114, 1184, 1186, 600, 718])

const JSON_TYPES = new Set([114, 3802])

const LOST_CONNECTION =
  'The server closed the connection. Disconnect, then open the connection again.'

class PostgreSQLManager extends BaseDatabaseManager {
  protected connections: Map<string, PostgreSQLConnection> = new Map()

  async connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult> {
    try {
      // Check if connection already exists
      if (this.connections.has(connectionId)) {
        const existing = this.connections.get(connectionId)!
        if (existing.isConnected) {
          return { success: true, message: 'Already connected to PostgreSQL' }
        }
      }

      // Import Client from pg dynamically
      const { Client, types } = await import('pg')

      // Create PostgreSQL client configuration
      const clientConfig = {
        host: config.host,
        port: config.port || 5432,
        database: config.database,
        user: config.username,
        password: config.password,
        ssl: (config.ssl || config.secure) && { rejectUnauthorized: !config.allowSelfSigned },
        connectionTimeoutMillis: config.timeout || 30000,
        query_timeout: 300000, // 5 minutes query timeout
        types: {
          getTypeParser: (oid: number, format?: any): any => {
            if (TEXT_TYPES.has(oid)) return String
            return JSON_TYPES.has(oid) ? parseJson : types.getTypeParser(oid, format)
          }
        }
      }

      const client = new Client(clientConfig)

      // Without a listener, a connection that drops while idle is an uncaught exception
      client.on('error', (error) => {
        console.error('PostgreSQL connection lost:', error.message)
        const lost = this.connections.get(connectionId)
        if (lost) lost.isConnected = false
      })

      // Connect to PostgreSQL
      await client.connect()

      // Test connection with a simple query
      await client.query('SELECT 1')

      // The server also rejects writes that a query prefix check cannot detect,
      // such as a CTE that deletes rows
      if (config.readonly) {
        await client.query('SET default_transaction_read_only = on')
      }

      // Store connection
      const connection: PostgreSQLConnection = {
        id: connectionId,
        config: {
          host: config.host,
          port: clientConfig.port,
          database: config.database,
          username: config.username,
          password: config.password,
          readonly: config.readonly
        },
        client,
        isConnected: true,
        lastUsed: new Date(),
        queue: new QueryQueue(async () => {
          const canceller = new Client(clientConfig)
          canceller.on('error', (error) =>
            console.error('PostgreSQL cancel failed:', error.message)
          )
          await canceller.connect()
          try {
            await canceller.query('SELECT pg_cancel_backend($1)', [(client as any).processID])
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
        message: `Connected to PostgreSQL database: ${config.database}`
      }
    } catch (error) {
      return {
        success: false,
        message: `Failed to connect to PostgreSQL: ${errorMessage(error)}`,
        error: errorMessage(error)
      }
    }
  }

  async disconnect(connectionId: string): Promise<{ success: boolean; message: string }> {
    const connection = this.connections.get(connectionId)
    if (!connection) {
      return { success: true, message: 'No active connection to disconnect' }
    }

    try {
      await connection.client.end()
    } catch (error) {
      console.error('Error closing PostgreSQL connection:', error)
    } finally {
      connection.isConnected = false
      this.connections.delete(connectionId)
      this.readonlyConnections.delete(connectionId)
    }
    return { success: true, message: 'Disconnected from PostgreSQL' }
  }

  isConnected(connectionId: string): boolean {
    return this.connections.get(connectionId)?.isConnected ?? false
  }

  getCapabilities(): DatabaseCapabilities {
    return {
      supportsTransactions: true,
      supportsBatchOperations: true,
      supportsReturning: true,
      supportsUpsert: true,
      supportsSchemas: true,
      requiresPrimaryKey: false,
      defaultSchema: 'public'
    }
  }

  private parseTableName(tableName: string): { schema: string; table: string } {
    if (tableName.includes('.')) {
      const parts = tableName.split('.')
      return { schema: parts[0], table: parts[1] }
    }
    return { schema: 'public', table: tableName }
  }

  private qualifyTable(tableName: string): string {
    const { schema, table } = this.parseTableName(tableName)
    return `${this.escapeIdentifier(schema)}.${this.escapeIdentifier(table)}`
  }

  protected escapeIdentifier(identifier: string): string {
    // PostgreSQL uses double quotes for identifiers
    return `"${identifier.replace(/"/g, '""')}"`
  }

  protected escapeValue(value: any): string {
    if (value === null || value === undefined) {
      return 'NULL'
    }
    if (typeof value === 'string') {
      return this.quoteString(value)
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false'
    }
    if (value instanceof Date) {
      return `'${value.toISOString()}'`
    }
    if (value instanceof Uint8Array) {
      return `'\\x${Buffer.from(value).toString('hex')}'`
    }
    if (typeof value === 'object') {
      return this.quoteString(JSON.stringify(value))
    }
    return String(value)
  }

  async query(connectionId: string, sql: string, queryId?: string): Promise<QueryResult> {
    return this.execute(connectionId, sql, this.isReadOnly(connectionId), queryId)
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

  async queryReadOnly(connectionId: string, sql: string): Promise<QueryResult> {
    return this.execute(connectionId, sql, true)
  }

  private async execute(
    connectionId: string,
    sql: string,
    readOnly: boolean,
    queryId?: string
  ): Promise<QueryResult> {
    const connection = this.connections.get(connectionId)
    if (!connection) {
      throw new Error('No active PostgreSQL connection')
    }
    if (!connection.isConnected) {
      return { success: false, error: LOST_CONNECTION, message: LOST_CONNECTION, data: [] }
    }

    // Validate read-only connections
    const validation = this.validateReadOnlyQuery(connectionId, sql)
    if (!validation.valid) {
      return {
        success: false,
        error: validation.error || 'Read-only validation failed',
        message: validation.error || 'Read-only validation failed',
        data: []
      }
    }

    connection.lastUsed = new Date()

    try {
      const result = await connection.queue.run<any>(
        () =>
          readOnly
            ? this.runInReadOnlyTransaction(connection.client, sql)
            : connection.client.query(sql),
        queryId
      )

      // A query that starts with WITH can still be a write
      const detected = this.detectQueryType(sql)
      const queryType =
        detected === QueryType.SELECT && result.command !== 'SELECT' ? QueryType.OTHER : detected

      return this.createQueryResult(
        true,
        'Query executed successfully',
        result.rows || [],
        undefined,
        queryType,
        result.rowCount || 0
      )
    } catch (error: any) {
      console.error('PostgreSQL query error:', error)
      return {
        success: false,
        error: error.message,
        message: error.message,
        data: []
      }
    }
  }

  // The session default alone is not enough, because a SELECT can turn it off with set_config().
  // The extended protocol rejects multiple statements, so the query cannot end the transaction.
  private async runInReadOnlyTransaction(client: any, sql: string): Promise<any> {
    // The rollback below would discard changes the user has not committed yet
    if (client.getTransactionStatus() !== 'I') {
      throw new Error('Finish the open transaction first')
    }

    await client.query('BEGIN TRANSACTION READ ONLY')
    try {
      return await client.query({ text: sql, queryMode: 'extended' })
    } finally {
      await client.query('ROLLBACK')
    }
  }

  async getDatabases(connectionId: string): Promise<DatabasesResult> {
    const result = await this.query(
      connectionId,
      'SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname'
    )

    if (result.success && result.data) {
      const databases = result.data.map((row: any) => row.datname)
      return {
        success: true,
        databases,
        message: `Found ${databases.length} databases`
      }
    }
    return {
      success: false,
      message: result.error || 'Failed to get databases'
    }
  }

  async getTables(connectionId: string, _database?: string): Promise<TablesResult> {
    const result = await this.query(
      connectionId,
      `SELECT schemaname, tablename FROM pg_tables
       WHERE schemaname NOT IN ('information_schema', 'pg_catalog', 'pg_toast')
       AND schemaname NOT LIKE 'pg_temp_%'
       AND schemaname NOT LIKE 'pg_toast_temp_%'
       ORDER BY schemaname, tablename`
    )

    if (result.success && result.data) {
      const tables = result.data.map((row: any) => `${row.schemaname}.${row.tablename}`)
      return {
        success: true,
        tables,
        message: `Found ${tables.length} tables`
      }
    }
    return {
      success: false,
      message: result.error || 'Failed to get tables'
    }
  }

  async getTableSchema(
    connectionId: string,
    tableName: string,
    _database?: string
  ): Promise<TableColumnsResult> {
    const { schema: schemaName, table: actualTableName } = this.parseTableName(tableName)

    const result = await this.query(
      connectionId,
      `SELECT
         column_name,
         data_type,
         is_nullable,
         column_default,
         EXISTS (
           SELECT 1 FROM pg_index i
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
           WHERE i.indrelid = to_regclass(${this.quoteString(this.qualifyTable(tableName))})
             AND i.indisprimary AND a.attname = column_name
         ) AS is_primary_key
       FROM information_schema.columns
       WHERE table_name = ${this.quoteString(actualTableName)}
       AND table_schema = ${this.quoteString(schemaName)}
       ORDER BY ordinal_position`
    )

    if (result.success && result.data) {
      const schema = result.data.map((row: any) => ({
        name: row.column_name,
        type: row.data_type,
        nullable: row.is_nullable === 'YES',
        default: row.column_default,
        isPrimaryKey: row.is_primary_key
      }))

      return {
        success: true,
        schema,
        message: `Retrieved schema for table ${tableName}`
      }
    }

    return {
      success: false,
      message: result.error || `Failed to get schema for table ${tableName}`
    }
  }

  protected overviewQueries(): OverviewQueries {
    return {
      columns: `SELECT n.nspname || '.' || c.relname AS table_name,
         a.attname AS column_name,
         format_type(a.atttypid, a.atttypmod) AS column_type,
         COALESCE(a.attnum = ANY(i.indkey), false) AS is_primary_key
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
       LEFT JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary
       WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND NOT c.relispartition
         AND n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\\_%'
       ORDER BY n.nspname, c.relname, a.attnum`,
      references: `SELECT n.nspname || '.' || c.relname AS table_name,
         a.attname AS column_name,
         tn.nspname || '.' || t.relname AS target_table,
         ta.attname AS target_column
       FROM pg_constraint k
       CROSS JOIN LATERAL unnest(k.conkey, k.confkey) AS pair(source, target)
       JOIN pg_class c ON c.oid = k.conrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_class t ON t.oid = k.confrelid
       JOIN pg_namespace tn ON tn.oid = t.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = pair.source
       JOIN pg_attribute ta ON ta.attrelid = t.oid AND ta.attnum = pair.target
       WHERE k.contype = 'f'`
    }
  }

  async getTableFullSchema(
    connectionId: string,
    tableName: string,
    _database?: string
  ): Promise<TableSchemaResult> {
    try {
      const { schema: schemaName, table: actualTableName } = this.parseTableName(tableName)

      // Get column information
      const columnResult = await this.query(
        connectionId,
        `SELECT
           column_name,
           data_type,
           is_nullable,
           column_default
         FROM information_schema.columns
         WHERE table_name = ${this.quoteString(actualTableName)}
         AND table_schema = ${this.quoteString(schemaName)}
         ORDER BY ordinal_position`
      )

      if (!columnResult.success || !columnResult.data) {
        return {
          success: false,
          message: columnResult.error || `Failed to get schema for table ${tableName}`
        }
      }

      const columns: ColumnSchema[] = columnResult.data.map((row: any) => ({
        name: row.column_name,
        type: row.data_type,
        nullable: row.is_nullable === 'YES',
        default: row.column_default
      }))

      // Get primary key information
      const qualifiedTableName = this.quoteString(this.qualifyTable(tableName))
      const pkResult = await this.query(
        connectionId,
        `SELECT a.attname
         FROM pg_index i
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
         WHERE i.indrelid = ${qualifiedTableName}::regclass AND i.indisprimary`
      )

      const primaryKeys: string[] =
        pkResult.success && pkResult.data ? pkResult.data.map((row: any) => row.attname) : []

      const schema: TableSchema = {
        columns,
        primaryKeys,
        uniqueKeys: [] // Would need additional query for unique keys
      }

      return {
        success: true,
        schema,
        message: `Retrieved full schema for table ${tableName}`
      }
    } catch (error: any) {
      return {
        success: false,
        message: `Error getting table schema: ${error.message}`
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
        const countResult = await this.query(
          connectionId,
          `SELECT COUNT(*) as total ${this.tableSource(options)}`
        )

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
    if (!connection?.isConnected) throw new Error(LOST_CONNECTION)
    const client = connection.client

    await connection.queue.run(async () => {
      // A cursor only lives inside a transaction. When the user has one open, the
      // savepoint keeps their changes if the export fails or is stopped.
      const isIdle = client.getTransactionStatus() === 'I'
      await client.query(isIdle ? 'BEGIN TRANSACTION READ ONLY' : 'SAVEPOINT datapup_export')
      try {
        await client.query({
          text: `DECLARE datapup_export NO SCROLL CURSOR FOR ${sql}`,
          queryMode: 'extended'
        })
        let rows: any[]
        do {
          rows = (await client.query(`FETCH ${BATCH_SIZE} FROM datapup_export`)).rows
          await onRows(rows)
        } while (rows.length === BATCH_SIZE)
      } finally {
        // The error that ended the export matters more than one from cleaning up
        const undo = isIdle
          ? 'ROLLBACK'
          : 'ROLLBACK TO SAVEPOINT datapup_export; RELEASE SAVEPOINT datapup_export'
        await client.query(undo).catch(() => {})
      }
    }, queryId)
  }

  private tableSource({ table, filters }: TableQueryOptions): string {
    let fromClause = `FROM ${this.qualifyTable(table)}`
    if (filters && filters.length > 0) {
      const whereClauses = filters.map((filter) => this.buildWhereClause(filter)).filter(Boolean)
      if (whereClauses.length > 0) {
        fromClause += ` WHERE ${whereClauses.join(' AND ')}`
      }
    }

    return fromClause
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

  protected buildWhereClause(filter: TableFilter): string {
    const { column, operator, value } = filter
    const escapedColumn = this.escapeIdentifier(column)

    switch (operator) {
      case '=':
      case '!=':
      case '>':
      case '<':
      case '>=':
      case '<=':
        return `${escapedColumn} ${operator} ${this.escapeValue(value)}`
      case 'LIKE':
      case 'NOT LIKE':
        return `CAST(${escapedColumn} AS TEXT) ${operator} ${this.escapeValue(`%${value}%`)}`
      case 'IN':
      case 'NOT IN':
        if (Array.isArray(value)) {
          const values = value.map((v) => this.escapeValue(v)).join(', ')
          return `${escapedColumn} ${operator} (${values})`
        }
        return `${escapedColumn} ${operator} (${this.escapeValue(value)})`
      case 'IS NULL':
      case 'IS NOT NULL':
        return `${escapedColumn} ${operator}`
      case 'BETWEEN':
      case 'NOT BETWEEN':
        if (Array.isArray(value) && value.length === 2) {
          return `${escapedColumn} ${operator} ${this.escapeValue(value[0])} AND ${this.escapeValue(value[1])}`
        }
        return ''
      default:
        return ''
    }
  }

  async insertRow(
    connectionId: string,
    table: string,
    data: Record<string, any>,
    _database?: string
  ): Promise<InsertResult> {
    const connection = this.connections.get(connectionId)
    if (!connection || !connection.isConnected) {
      return {
        success: false,
        message: LOST_CONNECTION,
        error: LOST_CONNECTION
      }
    }

    const qualifiedTable = this.qualifyTable(table)

    const entries = filledIn(data)
    const columns = entries.map(([col]) => this.escapeIdentifier(col)).join(', ')
    const values = entries.map(([, val]) => this.escapeValue(val)).join(', ')

    const sql = entries.length
      ? `INSERT INTO ${qualifiedTable} (${columns}) VALUES (${values})`
      : `INSERT INTO ${qualifiedTable} DEFAULT VALUES`

    const result = await this.query(connectionId, sql)
    return result as InsertResult
  }

  async updateRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    updates: Record<string, any>,
    _database?: string
  ): Promise<UpdateResult> {
    const connection = this.connections.get(connectionId)
    if (!connection || !connection.isConnected) {
      return {
        success: false,
        message: LOST_CONNECTION,
        error: LOST_CONNECTION,
        affectedRows: 0
      }
    }

    const qualifiedTable = this.qualifyTable(table)

    const setClauses = Object.entries(updates).map(([col, val]) => {
      return `${this.escapeIdentifier(col)} = ${this.escapeValue(val)}`
    })

    const whereClauses = Object.entries(primaryKey).map(([col, val]) => {
      return `${this.escapeIdentifier(col)} = ${this.escapeValue(val)}`
    })

    const sql = `UPDATE ${qualifiedTable} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')}`

    const result = await this.query(connectionId, sql)
    return result as UpdateResult
  }

  async deleteRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    _database?: string
  ): Promise<DeleteResult> {
    const connection = this.connections.get(connectionId)
    if (!connection || !connection.isConnected) {
      return {
        success: false,
        message: LOST_CONNECTION,
        error: LOST_CONNECTION,
        affectedRows: 0
      }
    }

    const qualifiedTable = this.qualifyTable(table)

    const whereClauses = Object.entries(primaryKey).map(([col, val]) => {
      return `${this.escapeIdentifier(col)} = ${this.escapeValue(val)}`
    })

    const sql = `DELETE FROM ${qualifiedTable} WHERE ${whereClauses.join(' AND ')}`

    const result = await this.query(connectionId, sql)
    return result as DeleteResult
  }

  getConnectionInfo(
    connectionId: string
  ): { host: string; port: number; database: string; type: string } | null {
    const connection = this.connections.get(connectionId)
    if (!connection) {
      return null
    }

    return {
      host: connection.config.host,
      port: connection.config.port,
      database: connection.config.database,
      type: 'postgresql'
    }
  }

  async cleanup(): Promise<void> {
    // Disconnect all connections
    const connectionIds = Array.from(this.connections.keys())
    for (const connectionId of connectionIds) {
      await this.disconnect(connectionId)
    }
  }
}

export { PostgreSQLManager }
