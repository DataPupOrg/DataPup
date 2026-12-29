import { existsSync } from 'fs'
import { BaseDatabaseManager, filledIn } from './base'
import { errorMessage } from './errors'
import { QueryQueue } from './queryQueue'
import {
  ConnectionResult,
  DatabaseCapabilities,
  DatabaseConfig,
  DeleteResult,
  InsertResult,
  OnRows,
  QueryResult,
  QueryType,
  TableFilter,
  TableQueryOptions,
  TableSchema,
  UpdateResult
} from './interface'

export const IN_MEMORY_PATH = ':memory:'

export interface FileConnection<Client> {
  path: string
  client: Client
  /** Keeps other queries from interrupting an export. */
  queue: QueryQueue
}

export interface ExecutionResult {
  rows: Record<string, unknown>[]
  affectedRows: number
}

/**
 * Shared behaviour for databases that live in a local file. The file path is
 * read from `config.database`.
 */
export abstract class FileDatabaseManager<Client> extends BaseDatabaseManager {
  protected connections: Map<string, FileConnection<Client>> = new Map()

  protected abstract readonly type: string
  protected abstract readonly label: string

  protected abstract open(path: string, readonly: boolean): Promise<Client>
  protected abstract close(client: Client): void
  protected abstract execute(client: Client, sql: string): Promise<ExecutionResult>
  protected abstract readBatches(
    client: Client,
    sql: string
  ): AsyncIterable<Record<string, unknown>[]>

  async connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult> {
    const path = config.database?.trim()
    if (!path) {
      return { success: false, message: `Choose a ${this.label} database file` }
    }
    if (path !== IN_MEMORY_PATH && !existsSync(path)) {
      return { success: false, message: `File not found: ${path}` }
    }

    try {
      const client = await this.open(path, Boolean(config.readonly))
      this.connections.set(connectionId, { path, client, queue: new QueryQueue(async () => {}) })
      if (config.readonly) {
        this.readonlyConnections.add(connectionId)
      }
      return { success: true, message: `Connected to ${this.label} database: ${path}` }
    } catch (error) {
      const message = errorMessage(error)
      return {
        success: false,
        message: `Failed to open ${this.label} database: ${message}`,
        error: message
      }
    }
  }

  async disconnect(connectionId: string): Promise<{ success: boolean; message: string }> {
    const connection = this.connections.get(connectionId)
    if (!connection) {
      return { success: true, message: 'No active connection to disconnect' }
    }

    this.connections.delete(connectionId)
    this.readonlyConnections.delete(connectionId)
    try {
      this.close(connection.client)
      return { success: true, message: `Disconnected from ${this.label}` }
    } catch (error) {
      return { success: false, message: `Failed to disconnect: ${errorMessage(error)}` }
    }
  }

  getCapabilities(): DatabaseCapabilities {
    return {
      supportsTransactions: true,
      supportsBatchOperations: true,
      supportsReturning: true,
      supportsUpsert: true,
      supportsSchemas: false,
      requiresPrimaryKey: false,
      defaultSchema: 'main'
    }
  }

  getConnectionInfo(
    connectionId: string
  ): { host: string; port: number; database: string; type: string } | null {
    const connection = this.connections.get(connectionId)
    if (!connection) return null

    return { host: connection.path, port: 0, database: 'main', type: this.type }
  }

  async query(connectionId: string, sql: string): Promise<QueryResult> {
    const connection = this.connections.get(connectionId)
    if (!connection) {
      return this.createQueryResult(
        false,
        `Not connected to ${this.label}`,
        undefined,
        'No active connection'
      )
    }

    const validation = this.validateReadOnlyQuery(connectionId, sql)
    if (!validation.valid) {
      return this.createQueryResult(false, validation.error!, undefined, validation.error)
    }

    const queryType = this.detectQueryType(sql)
    try {
      const { rows, affectedRows } = await connection.queue.run(() =>
        this.execute(connection.client, sql)
      )
      return this.createQueryResult(
        true,
        'Query executed successfully',
        rows,
        undefined,
        queryType,
        affectedRows
      )
    } catch (error) {
      const message = errorMessage(error)
      return this.createQueryResult(false, message, undefined, message, queryType)
    }
  }

  async queryTable(connectionId: string, options: TableQueryOptions): Promise<QueryResult> {
    const { limit, offset, skipTotal } = options

    const result = await this.query(connectionId, this.tableSelect(connectionId, options))
    if (!result.success || !limit || skipTotal) return result

    const source = this.tableSource(connectionId, options)
    const count = await this.query(connectionId, `SELECT COUNT(*) AS total ${source}`)
    if (!count.success) return result

    const totalRows = Number(count.data![0].total)
    const rowsSeen = (offset ?? 0) + result.data!.length
    return { ...result, totalRows, hasMore: rowsSeen < totalRows }
  }

  protected async streamRows(connectionId: string, sql: string, onRows: OnRows): Promise<void> {
    const connection = this.connections.get(connectionId)
    if (!connection) throw new Error(`Not connected to ${this.label}`)

    await connection.queue.run(async () => {
      for await (const rows of this.readBatches(connection.client, sql)) await onRows(rows)
    })
  }

  private tableSource(
    connectionId: string,
    { database, table, filters = [] }: TableQueryOptions
  ): string {
    const source = `FROM ${this.qualifyTable(connectionId, table, database)}`
    const conditions = filters.map((filter) => this.buildWhereClause(filter)).filter(Boolean)
    return conditions.length > 0 ? `${source} WHERE ${conditions.join(' AND ')}` : source
  }

  protected tableSelect(connectionId: string, options: TableQueryOptions): string {
    const { orderBy = [], limit, offset } = options
    let sql = `SELECT * ${this.tableSource(connectionId, options)}`
    if (orderBy.length > 0) {
      const columns = orderBy.map(
        ({ column, direction }) =>
          `${this.escapeIdentifier(column)} ${direction === 'desc' ? 'DESC' : 'ASC'}`
      )
      sql += ` ORDER BY ${columns.join(', ')}`
    }
    if (limit) {
      sql += ` LIMIT ${limit}`
      if (offset) sql += ` OFFSET ${offset}`
    }
    return sql
  }

  async insertRow(
    connectionId: string,
    table: string,
    data: Record<string, any>,
    database?: string
  ): Promise<InsertResult> {
    const entries = filledIn(data)
    const target = this.qualifyTable(connectionId, table, database)
    if (entries.length === 0) {
      return this.query(connectionId, `INSERT INTO ${target} DEFAULT VALUES`)
    }

    const columns = entries.map(([column]) => this.escapeIdentifier(column)).join(', ')
    const values = entries.map(([, value]) => this.escapeValue(value)).join(', ')
    return this.query(connectionId, `INSERT INTO ${target} (${columns}) VALUES (${values})`)
  }

  async updateRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    updates: Record<string, any>,
    database?: string
  ): Promise<UpdateResult> {
    const assignments = Object.entries(updates).map(
      ([column, value]) =>
        `${this.escapeIdentifier(column)} = ${this.escapeValue(value === '' ? null : value)}`
    )
    const sql = `UPDATE ${this.qualifyTable(connectionId, table, database)} SET ${assignments.join(', ')} WHERE ${this.matchRow(primaryKey)}`
    return (await this.query(connectionId, sql)) as UpdateResult
  }

  async deleteRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    database?: string
  ): Promise<DeleteResult> {
    const sql = `DELETE FROM ${this.qualifyTable(connectionId, table, database)} WHERE ${this.matchRow(primaryKey)}`
    return (await this.query(connectionId, sql)) as DeleteResult
  }

  async getTableFullSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<{ success: boolean; schema?: TableSchema; message: string }> {
    const {
      success,
      schema: columns,
      message
    } = await this.getTableSchema(connectionId, tableName, database)
    if (!success || !columns) return { success: false, message }

    const primaryKeys = columns.filter((column) => column.isPrimaryKey).map((column) => column.name)
    return { success: true, schema: { columns, primaryKeys, uniqueKeys: [] }, message }
  }

  async cleanup(): Promise<void> {
    await Promise.all(this.getAllConnections().map((id) => this.disconnect(id)))
  }

  protected detectQueryType(sql: string): QueryType {
    const statement = sql.replace(/^(\s+|--.*(\n|$)|\/\*[\s\S]*?\*\/)+/, '')
    if (/^PRAGMA\b/i.test(statement)) return QueryType.SYSTEM
    if (/^VALUES\b/i.test(statement)) return QueryType.SELECT
    return super.detectQueryType(statement)
  }

  protected buildWhereClause({ column, operator, value }: TableFilter): string {
    const identifier = this.escapeIdentifier(column)

    switch (operator) {
      case 'IS NULL':
      case 'IS NOT NULL':
        return `${identifier} ${operator}`
      case 'IN':
      case 'NOT IN': {
        const values = Array.isArray(value) ? value : [value]
        return `${identifier} ${operator} (${values.map((v) => this.escapeValue(v)).join(', ')})`
      }
      case 'LIKE':
      case 'NOT LIKE':
        return `CAST(${identifier} AS VARCHAR) ${operator} ${this.escapeValue(`%${value}%`)}`
      case 'BETWEEN':
      case 'NOT BETWEEN':
        if (!Array.isArray(value) || value.length !== 2) return ''
        return `${identifier} ${operator} ${this.escapeValue(value[0])} AND ${this.escapeValue(value[1])}`
      default:
        return `${identifier} ${operator} ${this.escapeValue(value)}`
    }
  }

  protected escapeIdentifier(identifier: string): string {
    return `"${identifier.replace(/"/g, '""')}"`
  }

  protected escapeValue(value: any): string {
    if (value === null || value === undefined) return 'NULL'
    if (typeof value === 'number') return String(value)
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
    return `'${text.replace(/'/g, "''")}'`
  }

  protected qualifyTable(_connectionId: string, table: string, database = 'main'): string {
    return `${this.escapeIdentifier(database)}.${this.escapeIdentifier(table)}`
  }

  private matchRow(primaryKey: Record<string, any>): string {
    const conditions = Object.entries(primaryKey).map(
      ([column, value]) =>
        `${this.escapeIdentifier(column)} IS NOT DISTINCT FROM ${this.escapeValue(value)}`
    )
    if (conditions.length === 0) {
      throw new Error('A primary key is required to change a row')
    }
    return conditions.join(' AND ')
  }
}
