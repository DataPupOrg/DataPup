import type { DatabaseManager } from '../../database/manager'
import type { TableOverview } from '../../database/interface'
import { QueryPerformanceAnalyzer } from './queryPerformanceAnalyzer'

const MAX_SUGGESTIONS = 5

const matches = (name: string, pattern: string) =>
  name.toLowerCase().includes(pattern.toLowerCase())

/** PostgreSQL tables carry their schema, which the model may leave out for public. */
const isTable = (name: string, wanted: string) =>
  [wanted, `public.${wanted}`].some((option) => option.toLowerCase() === name.toLowerCase())

/** What the model can look up while it answers one question. */
export class AITools {
  private readonly analyzer: QueryPerformanceAnalyzer
  /** Tables by database, so one question reads each schema once. */
  private readonly overviews = new Map<string, ReturnType<DatabaseManager['getSchemaOverview']>>()

  constructor(
    private readonly databaseManager: DatabaseManager,
    private readonly connectionId: string,
    private readonly currentDatabase?: string
  ) {
    this.analyzer = new QueryPerformanceAnalyzer(databaseManager)
  }

  getOverview(database = this.currentDatabase) {
    const key = database ?? ''
    const overview =
      this.overviews.get(key) ?? this.databaseManager.getSchemaOverview(this.connectionId, database)
    this.overviews.set(key, overview)
    return overview
  }

  listDatabases() {
    return this.databaseManager.getDatabases(this.connectionId)
  }

  async listTables(database?: string) {
    return this.withTables(database, (tables) => ({
      success: true,
      tables: tables.map((table) => table.name)
    }))
  }

  async getTableSchema(name: string, database = this.currentDatabase) {
    return this.withTables(database, async (tables) => {
      const table =
        tables.find((candidate) => candidate.name === name) ??
        tables.find((candidate) => isTable(candidate.name, name))
      if (!table) {
        const similar = tables.map((other) => other.name).filter((other) => matches(other, name))
        const hint =
          similar.length > 0 ? ` Similar: ${similar.slice(0, MAX_SUGGESTIONS).join(', ')}` : ''
        return { success: false, error: `There is no table named ${name}.${hint}` }
      }

      const result = await this.databaseManager.getTableSchema(
        this.connectionId,
        table.name,
        database
      )
      if (!result.success) return result
      return {
        success: true,
        table: table.name,
        columns: result.schema,
        primaryKey: table.columns.filter((column) => column.isPrimaryKey).map(({ name }) => name),
        references: table.references
      }
    })
  }

  getSampleRows(table: string, limit: number, database = this.currentDatabase) {
    return this.databaseManager.queryTable(this.connectionId, {
      database,
      table,
      limit,
      skipTotal: true
    })
  }

  async searchTables(pattern: string, database?: string) {
    return this.withTables(database, (tables) => ({
      success: true,
      tables: tables.map((table) => table.name).filter((name) => matches(name, pattern))
    }))
  }

  async searchColumns(pattern: string, database?: string) {
    return this.withTables(database, (tables) => ({
      success: true,
      columns: tables.flatMap((table) =>
        table.columns
          .filter((column) => matches(column.name, pattern))
          .map((column) => ({ table: table.name, column: column.name, type: column.type }))
      )
    }))
  }

  async analyzeQueryPerformance(sql: string) {
    const { success, error, analysis } = await this.analyzer.analyzeQueryPerformance(
      this.connectionId,
      sql,
      this.currentDatabase
    )
    if (!success || !analysis) return { success: false, error }

    const {
      planSummary: plan,
      executionTimeMs,
      estimatedCost,
      actualRows,
      estimatedRows
    } = analysis
    return { success: true, executionTimeMs, estimatedCost, actualRows, estimatedRows, plan }
  }

  findQueryError(sql: string) {
    return this.analyzer.findQueryError(this.connectionId, sql)
  }

  private async withTables<T extends { success: boolean }>(
    database: string | undefined,
    read: (tables: TableOverview[]) => T | Promise<T>
  ) {
    const { success, tables, error, message } = await this.getOverview(database)
    if (!success || !tables) return { success: false, error: error || message }
    return read(tables)
  }
}
