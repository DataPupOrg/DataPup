import { DatabaseManager } from '../../database/manager'
import { logger } from '../../utils/logger'
import { QueryPerformanceAnalyzer } from './queryPerformanceAnalyzer'
import { QueryPerformanceResult } from '../../database/interface'

export class AITools {
  private databaseManager: DatabaseManager
  private queryPerformanceAnalyzer: QueryPerformanceAnalyzer

  constructor(databaseManager: DatabaseManager) {
    this.databaseManager = databaseManager
    this.queryPerformanceAnalyzer = new QueryPerformanceAnalyzer(databaseManager)
  }

  async listDatabases(connectionId: string) {
    return await this.databaseManager.getDatabases(connectionId)
  }

  async listTables(connectionId: string, database?: string) {
    return await this.databaseManager.getTables(connectionId, database)
  }

  async getTableSchema(connectionId: string, tableName: string, database?: string) {
    return await this.databaseManager.getTableSchema(connectionId, tableName, database)
  }

  async getSampleRows(
    connectionId: string,
    database: string | undefined,
    tableName: string,
    limit: number = 5
  ) {
    try {
      return await this.databaseManager.queryTable(connectionId, {
        database: database ?? '',
        table: tableName,
        limit,
        skipTotal: true
      })
    } catch (error) {
      logger.error('Error getting sample rows:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    }
  }

  async searchTables(connectionId: string, pattern: string, database?: string) {
    try {
      const tablesResult = await this.databaseManager.getTables(connectionId, database)
      if (!tablesResult.success || !tablesResult.tables) {
        return { success: false, tables: [], error: tablesResult.error }
      }
      const filtered = tablesResult.tables.filter((table) =>
        table.toLowerCase().includes(pattern.toLowerCase())
      )
      return { success: true, tables: filtered }
    } catch (error) {
      logger.error('Error searching tables:', error)
      return {
        success: false,
        tables: [],
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    }
  }

  async searchColumns(connectionId: string, pattern: string, database?: string) {
    try {
      const tablesResult = await this.databaseManager.getTables(connectionId, database)
      if (!tablesResult.success || !tablesResult.tables) {
        return { success: false, columns: [], error: tablesResult.error }
      }

      const matchingColumns: Array<{ table: string; column: string; type: string }> = []

      for (const table of tablesResult.tables) {
        const schemaResult = await this.databaseManager.getTableSchema(
          connectionId,
          table,
          database
        )
        if (schemaResult.success && schemaResult.schema) {
          for (const col of schemaResult.schema) {
            const columnName = col.name || col.field || col[0]
            if (columnName && columnName.toLowerCase().includes(pattern.toLowerCase())) {
              matchingColumns.push({
                table,
                column: columnName,
                type: col.type || col[1] || 'unknown'
              })
            }
          }
        }
      }

      return { success: true, columns: matchingColumns }
    } catch (error) {
      logger.error('Error searching columns:', error)
      return {
        success: false,
        columns: [],
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    }
  }

  async analyzeQueryPerformance(
    connectionId: string,
    sql: string,
    database?: string
  ): Promise<QueryPerformanceResult> {
    return await this.queryPerformanceAnalyzer.analyzeQueryPerformance(connectionId, sql, database)
  }
}
