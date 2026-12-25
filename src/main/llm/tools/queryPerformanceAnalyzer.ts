import { DatabaseManager } from '../../database/manager'
import {
  QueryPerformanceResult,
  ExecutionPlanAnalysis,
  DatabaseExplainConfig,
  QueryType
} from '../../database/interface'
import { logger } from '../../utils/logger'

const LEADING_COMMENTS = /^(\s+|--.*(\n|$)|\/\*[\s\S]*?\*\/)+/

export class QueryPerformanceAnalyzer {
  private databaseManager: DatabaseManager
  private explainConfigs: DatabaseExplainConfig

  constructor(databaseManager: DatabaseManager) {
    this.databaseManager = databaseManager
    this.explainConfigs = {
      postgresql: 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)',
      mysql: 'EXPLAIN FORMAT=JSON',
      mariadb: 'EXPLAIN FORMAT=JSON',
      sqlite: 'EXPLAIN QUERY PLAN',
      clickhouse: 'EXPLAIN',
      default: 'EXPLAIN'
    }
  }

  /**
   * Analyzes SQL query performance using database-specific EXPLAIN ANALYZE commands
   * @param connectionId - Database connection identifier
   * @param sql - SQL query to analyze for performance
   * @param database - Optional database name, uses connection default if not specified
   * @returns Promise resolving to query performance analysis results
   * @throws Error if database connection is invalid or query analysis fails
   */
  async analyzeQueryPerformance(
    connectionId: string,
    sql: string,
    database?: string
  ): Promise<QueryPerformanceResult> {
    if (!this.isSingleStatement(sql)) {
      return {
        success: false,
        error: 'Only a single SELECT, WITH, INSERT, UPDATE or DELETE statement can be analyzed',
        originalQuery: sql
      }
    }

    try {
      const databaseType = this.getDatabaseType(connectionId)
      let explainQuery = this.buildExplainQuery(sql, databaseType)

      logger.debug(`Analyzing query performance for ${databaseType}: ${explainQuery}`)

      let result = await this.databaseManager.queryReadOnly(connectionId, explainQuery)

      // If the database-specific EXPLAIN fails, try basic EXPLAIN as fallback
      if (!result.success && databaseType !== 'unknown') {
        logger.warn(`Database-specific EXPLAIN failed, trying basic EXPLAIN: ${result.error}`)
        explainQuery = `EXPLAIN ${sql}`
        result = await this.databaseManager.queryReadOnly(connectionId, explainQuery)
      }

      if (!result.success) {
        return {
          success: false,
          error: `Failed to analyze query: ${result.error}`,
          originalQuery: sql,
          attemptedQuery: explainQuery
        }
      }

      const analysis = this.parseExecutionPlan(result.data, sql, databaseType)

      return {
        success: true,
        executionPlan: result.data,
        analysis,
        originalQuery: sql,
        explainQuery,
        databaseType,
        database: database || 'default'
      }
    } catch (error) {
      logger.error('Error analyzing query performance:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        originalQuery: sql
      }
    }
  }

  /**
   * Asks the database to plan a query without running it.
   * @returns The reason the database rejects the query, or undefined when it is fine
   * or cannot be checked. Only single reads are checked.
   */
  async findQueryError(connectionId: string, sql: string): Promise<string | undefined> {
    const statement = sql.replace(LEADING_COMMENTS, '').trim().replace(/;$/, '')
    if (!this.isSingleStatement(statement) || !this.isReadStatement(statement)) return undefined

    const explain =
      this.getDatabaseType(connectionId) === 'sqlite' ? 'EXPLAIN QUERY PLAN' : 'EXPLAIN'
    const result = await this.databaseManager.queryReadOnly(connectionId, `${explain} ${statement}`)
    if (result.success) return undefined

    // An open transaction or a lost connection fails every query, not just this one
    const control = await this.databaseManager.queryReadOnly(connectionId, `${explain} SELECT 1`)
    return control.success ? result.error || result.message : undefined
  }

  /**
   * Detects the database type from connection information
   * @param connectionId - Database connection identifier
   * @returns Database type string (postgresql, mysql, clickhouse, or unknown)
   */
  private getDatabaseType(connectionId: string): string {
    const connectionInfo = this.databaseManager.getConnectionInfo(connectionId)
    if (!connectionInfo) {
      return 'unknown'
    }
    return connectionInfo.type?.toLowerCase() || 'unknown'
  }

  /**
   * Builds database-specific EXPLAIN command with appropriate syntax and options
   * @param sql - Original SQL query to wrap with EXPLAIN
   * @param databaseType - Database type (postgresql, mysql, clickhouse, etc.)
   * @returns Complete EXPLAIN command optimized for the specific database
   */
  private buildExplainQuery(sql: string, databaseType: string): string {
    switch (databaseType) {
      case 'postgresql':
      case 'postgres':
        // EXPLAIN ANALYZE runs the statement, so only use it for reads
        return this.isReadStatement(sql)
          ? `${this.explainConfigs.postgresql} ${sql}`
          : `EXPLAIN (FORMAT JSON) ${sql}`
      case 'mysql':
        return `${this.explainConfigs.mysql} ${sql}`
      case 'mariadb':
        return `${this.explainConfigs.mariadb} ${sql}`
      case 'sqlite':
        return `${this.explainConfigs.sqlite} ${sql}`
      case 'clickhouse':
        return `${this.explainConfigs.clickhouse} ${sql}`
      default:
        return `${this.explainConfigs.default} ${sql}`
    }
  }

  // The text after EXPLAIN comes from the model. Requiring a known keyword also stops
  // "ANALYZE DELETE ..." from turning the plain EXPLAIN fallback into one that runs the query.
  private isSingleStatement(sql: string): boolean {
    const statement = sql.trim().replace(/;$/, '')
    return /^(SELECT|WITH|INSERT|UPDATE|DELETE)\b/i.test(statement) && !statement.includes(';')
  }

  private isReadStatement(sql: string): boolean {
    return /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT|UPDATE|DELETE|MERGE|INTO)\b/i.test(sql)
  }

  /**
   * Parses execution plan data into structured format for AI analysis
   * @param planData - Raw execution plan data from database
   * @param originalQuery - Original SQL query that was analyzed
   * @param databaseType - Database type for context-specific parsing
   * @returns Structured execution plan analysis with metrics and formatted data
   */
  private parseExecutionPlan(
    planData: any,
    originalQuery: string,
    databaseType: string
  ): ExecutionPlanAnalysis {
    const queryType = this.detectQueryType(originalQuery)
    const planSummary = this.formatPlanForAI(planData)

    // Extract performance metrics based on database type
    const metrics = this.extractPerformanceMetrics(planData, databaseType)

    return {
      rawPlan: planData,
      queryType,
      planSummary,
      databaseType,
      executionTimeMs: metrics.executionTimeMs,
      estimatedCost: metrics.estimatedCost,
      actualRows: metrics.actualRows,
      estimatedRows: metrics.estimatedRows,
      note: 'Raw execution plan data for AI analysis and optimization suggestions'
    }
  }

  /**
   * Detects the type of SQL query from the query string
   * @param sql - SQL query string to analyze
   * @returns QueryType enum value (SELECT, INSERT, UPDATE, DELETE, DDL, SYSTEM, or OTHER)
   */
  private detectQueryType(sql: string): QueryType {
    const upperSql = sql.trim().toUpperCase()
    if (upperSql.startsWith('SELECT')) return QueryType.SELECT
    if (upperSql.startsWith('INSERT')) return QueryType.INSERT
    if (upperSql.startsWith('UPDATE')) return QueryType.UPDATE
    if (upperSql.startsWith('DELETE')) return QueryType.DELETE
    if (
      upperSql.startsWith('CREATE') ||
      upperSql.startsWith('ALTER') ||
      upperSql.startsWith('DROP')
    ) {
      return QueryType.DDL
    }
    if (upperSql.startsWith('SHOW') || upperSql.startsWith('DESCRIBE')) {
      return QueryType.SYSTEM
    }
    return QueryType.OTHER
  }

  /**
   * Formats execution plan data into AI-readable string format
   * @param planData - Raw execution plan data in various formats (string, array, object)
   * @returns Formatted string representation optimized for AI analysis
   */
  private formatPlanForAI(planData: any): string {
    if (typeof planData === 'string') {
      return planData
    }
    if (Array.isArray(planData)) {
      return planData.map((row) => JSON.stringify(row)).join('\n')
    }
    return JSON.stringify(planData, null, 2)
  }

  /**
   * Extracts performance metrics from database execution plan data
   * @param planData - Raw execution plan data from database
   * @param databaseType - Database type for format-specific parsing
   * @returns Object containing execution time, costs, and row estimates
   */
  private extractPerformanceMetrics(planData: any, databaseType: string) {
    const metrics: {
      executionTimeMs?: number
      estimatedCost?: number
      actualRows?: number
      estimatedRows?: number
    } = {}

    try {
      const plan = this.unwrapJsonPlan(planData)

      if (databaseType === 'postgresql' && plan?.[0]?.Plan) {
        const root = plan[0].Plan
        metrics.executionTimeMs = plan[0]['Execution Time']
        metrics.actualRows = root['Actual Rows']
        metrics.estimatedRows = root['Plan Rows']
        metrics.estimatedCost = root['Total Cost']
      } else if (databaseType === 'mysql' && plan?.query_block) {
        const cost = plan.query_block.cost_info?.query_cost
        metrics.estimatedCost = cost === undefined ? undefined : Number(cost)
      }

      // For other databases or text format, try to extract from string
      if (typeof planData === 'string') {
        const timeMatch = planData.match(/actual time=([\d.]+)\.\.([\d.]+)/)
        if (timeMatch) {
          metrics.executionTimeMs = parseFloat(timeMatch[2])
        }
      }
    } catch (error) {
      logger.debug('Could not extract performance metrics:', error)
    }

    return metrics
  }

  // Drivers return a JSON plan as one row with one column, e.g. [{ 'QUERY PLAN': [...] }]
  private unwrapJsonPlan(planData: any): any {
    const row = Array.isArray(planData) ? planData[0] : undefined
    if (!row || typeof row !== 'object') return undefined

    const plan = Object.values(row)[0]
    return typeof plan === 'string' ? JSON.parse(plan) : plan
  }
}
