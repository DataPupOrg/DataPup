import {
  DatabaseManagerInterface,
  DatabaseConfig,
  ConnectionResult,
  QueryResult,
  InsertResult,
  UpdateResult,
  DeleteResult,
  DatabaseCapabilities,
  TransactionHandle,
  BulkOperation,
  BulkOperationResult,
  TableQueryOptions,
  OnRows,
  DatabasesResult,
  TablesResult,
  TableColumnsResult,
  TableSchemaResult,
  SchemaOverviewResult
} from './interface'
import { DatabaseManagerFactory } from './factory'

const DEFAULT_CAPABILITIES: DatabaseCapabilities = {
  supportsTransactions: false,
  supportsBatchOperations: false,
  supportsReturning: false,
  supportsUpsert: false,
  supportsSchemas: true,
  requiresPrimaryKey: false
}

interface OperationResult {
  success: boolean
  message: string
  error?: string
}

class DatabaseManager {
  private factory: DatabaseManagerFactory
  private activeConnection: { id: string; type: string; manager: DatabaseManagerInterface } | null =
    null

  constructor() {
    this.factory = new DatabaseManagerFactory()
  }

  private getActiveManager(connectionId: string): DatabaseManagerInterface | null {
    return this.activeConnection?.id === connectionId ? this.activeConnection.manager : null
  }

  private requireManager(connectionId: string): DatabaseManagerInterface {
    const manager = this.getActiveManager(connectionId)
    if (!manager) throw new Error('Connection not found')
    return manager
  }

  // Runs an operation on the active connection and turns a missing connection
  // or a thrown error into a failed result.
  private async run<T extends OperationResult>(
    connectionId: string,
    failureMessage: string,
    operation: (manager: DatabaseManagerInterface) => Promise<T>
  ): Promise<T | OperationResult> {
    const manager = this.getActiveManager(connectionId)
    if (!manager) {
      return {
        success: false,
        message: 'Connection not found. Please connect first.',
        error: 'No active connection'
      }
    }

    try {
      return await operation(manager)
    } catch (error) {
      console.error(`${failureMessage}:`, error)
      return {
        success: false,
        message: failureMessage,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  private unsupportedTypeResult(type: string): ConnectionResult {
    return {
      success: false,
      message: `Unsupported database type: ${type}`,
      error: 'Database type not supported'
    }
  }

  async testConnection(config: DatabaseConfig): Promise<ConnectionResult> {
    const manager = this.factory.getManager(config.type)
    if (!manager) return this.unsupportedTypeResult(config.type)

    try {
      const testConnectionId = `test_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
      const result = await manager.connect(config, testConnectionId)
      if (!result.success) return result

      await manager.disconnect(testConnectionId)
      return { success: true, message: 'Connection test successful' }
    } catch (error) {
      console.error('Database test connection error:', error)
      return {
        success: false,
        message: 'Failed to test connection',
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  async connect(config: DatabaseConfig, connectionId: string): Promise<ConnectionResult> {
    const manager = this.factory.getManager(config.type)
    if (!manager) return this.unsupportedTypeResult(config.type)

    try {
      // Only one connection is active at a time
      if (this.activeConnection) {
        await this.disconnect(this.activeConnection.id)
      }

      const result = await manager.connect(config, connectionId)
      if (result.success) {
        this.activeConnection = { id: connectionId, type: config.type, manager }
      }
      return result
    } catch (error) {
      console.error('Database connection error:', error)
      return {
        success: false,
        message: 'Failed to connect to database',
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  async disconnect(connectionId: string): Promise<OperationResult> {
    const result = await this.run(connectionId, 'Failed to disconnect from database', (manager) =>
      manager.disconnect(connectionId)
    )
    if (result.success) {
      this.activeConnection = null
    }
    return result
  }

  async query(connectionId: string, sql: string, sessionId?: string): Promise<QueryResult> {
    return this.run(connectionId, 'Query execution failed', (manager) =>
      manager.query(connectionId, sql, sessionId)
    )
  }

  async queryReadOnly(connectionId: string, sql: string): Promise<QueryResult> {
    return this.run(connectionId, 'Query execution failed', (manager) =>
      manager.queryReadOnly(connectionId, sql)
    )
  }

  async cancelQuery(connectionId: string, queryId: string): Promise<OperationResult> {
    return this.run(connectionId, 'Failed to cancel query', (manager) =>
      manager.cancelQuery(connectionId, queryId)
    )
  }

  async queryTable(
    connectionId: string,
    options: TableQueryOptions,
    sessionId?: string
  ): Promise<QueryResult> {
    return this.run(connectionId, 'Table query execution failed', (manager) =>
      manager.queryTable(connectionId, options, sessionId)
    )
  }

  async streamTable(
    connectionId: string,
    options: TableQueryOptions,
    onRows: OnRows,
    queryId: string
  ): Promise<void> {
    await this.requireManager(connectionId).streamTable(connectionId, options, onRows, queryId)
  }

  async streamQuery(
    connectionId: string,
    sql: string,
    onRows: OnRows,
    queryId: string
  ): Promise<void> {
    await this.requireManager(connectionId).streamQuery(connectionId, sql, onRows, queryId)
  }

  async getDatabases(connectionId: string): Promise<DatabasesResult> {
    return this.run(connectionId, 'Failed to get databases', (manager) =>
      manager.getDatabases(connectionId)
    )
  }

  async getTables(connectionId: string, database?: string): Promise<TablesResult> {
    return this.run(connectionId, 'Failed to get tables', (manager) =>
      manager.getTables(connectionId, database)
    )
  }

  async getTableSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableColumnsResult> {
    return this.run(connectionId, 'Failed to get table schema', (manager) =>
      manager.getTableSchema(connectionId, tableName, database)
    )
  }

  async getTableFullSchema(
    connectionId: string,
    tableName: string,
    database?: string
  ): Promise<TableSchemaResult> {
    return this.run(connectionId, 'Failed to get table schema', (manager) =>
      manager.getTableFullSchema(connectionId, tableName, database)
    )
  }

  async getSchemaOverview(connectionId: string, database?: string): Promise<SchemaOverviewResult> {
    return this.run(connectionId, 'Failed to get the schema overview', (manager) =>
      manager.getSchemaOverview(connectionId, database)
    )
  }

  isConnected(connectionId: string): boolean {
    return this.getActiveManager(connectionId)?.isConnected(connectionId) ?? false
  }

  isReadOnly(connectionId: string): boolean {
    return this.getActiveManager(connectionId)?.isReadOnly(connectionId) ?? false
  }

  getConnectionInfo(
    connectionId: string
  ): { type: string; host: string; port: number; database: string } | null {
    return this.getActiveManager(connectionId)?.getConnectionInfo(connectionId) ?? null
  }

  getAllConnections(): string[] {
    return this.factory
      .getSupportedTypes()
      .flatMap((type) => this.factory.getManager(type)?.getAllConnections() ?? [])
  }

  getSupportedDatabaseTypes(): string[] {
    return this.factory.getSupportedTypes()
  }

  getCapabilities(): DatabaseCapabilities {
    return this.activeConnection?.manager.getCapabilities() ?? DEFAULT_CAPABILITIES
  }

  async insertRow(
    connectionId: string,
    table: string,
    data: Record<string, any>,
    database?: string
  ): Promise<InsertResult> {
    return this.run(connectionId, 'Insert operation failed', (manager) =>
      manager.insertRow(connectionId, table, data, database)
    )
  }

  async updateRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    updates: Record<string, any>,
    database?: string
  ): Promise<UpdateResult> {
    const result = await this.run(connectionId, 'Update operation failed', (manager) =>
      manager.updateRow(connectionId, table, primaryKey, updates, database)
    )
    return { affectedRows: 0, ...result }
  }

  async deleteRow(
    connectionId: string,
    table: string,
    primaryKey: Record<string, any>,
    database?: string
  ): Promise<DeleteResult> {
    const result = await this.run(connectionId, 'Delete operation failed', (manager) =>
      manager.deleteRow(connectionId, table, primaryKey, database)
    )
    return { affectedRows: 0, ...result }
  }

  async cleanup(): Promise<void> {
    if (this.activeConnection) {
      await this.disconnect(this.activeConnection.id)
    }
  }

  async supportsTransactions(connectionId: string): Promise<boolean> {
    return this.getActiveManager(connectionId)?.supportsTransactions(connectionId) ?? false
  }

  async beginTransaction(connectionId: string): Promise<TransactionHandle> {
    return this.requireManager(connectionId).beginTransaction(connectionId)
  }

  async executeBulkOperations(
    connectionId: string,
    operations: BulkOperation[]
  ): Promise<BulkOperationResult> {
    const manager = this.getActiveManager(connectionId)
    if (!manager) return { success: false, results: [], error: 'Connection not found' }
    return manager.executeBulkOperations(connectionId, operations)
  }

  async getPrimaryKeys(connectionId: string, table: string, database?: string): Promise<string[]> {
    return this.getActiveManager(connectionId)?.getPrimaryKeys(connectionId, table, database) ?? []
  }
}

export { DatabaseManager }
