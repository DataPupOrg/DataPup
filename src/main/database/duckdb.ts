import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api'
import { ExecutionResult, FileDatabaseManager, IN_MEMORY_PATH } from './file'
import { ColumnSchema, OverviewQueries, QueryType } from './interface'

interface DuckDBClient {
  instance: DuckDBInstance
  connection: DuckDBConnection
  catalog: string
}

/** DuckDB schemas are shown as databases in the explorer. */
export class DuckDBManager extends FileDatabaseManager<DuckDBClient> {
  protected readonly type = 'duckdb'
  protected readonly label = 'DuckDB'

  protected async open(path: string, readonly: boolean): Promise<DuckDBClient> {
    const { DuckDBInstance } = await import('@duckdb/node-api')
    if (readonly && path === IN_MEMORY_PATH) {
      throw new Error('In-memory databases cannot be read-only')
    }
    // READ_ONLY only protects the database file. Without external access, queries
    // cannot read or write other files either.
    const options = readonly
      ? { access_mode: 'READ_ONLY', enable_external_access: 'false' }
      : undefined
    // The cache shares one instance per file, which DuckDB requires within a process.
    const instance = await DuckDBInstance.fromCache(path, options)
    const connection = await instance.connect()
    const reader = await connection.runAndReadAll('SELECT current_database() AS name')
    return { instance, connection, catalog: String(reader.getRowObjects()[0].name) }
  }

  protected close({ instance, connection }: DuckDBClient): void {
    connection.closeSync()
    instance.closeSync()
  }

  protected async execute({ connection }: DuckDBClient, sql: string): Promise<ExecutionResult> {
    const { ResultReturnType } = await import('@duckdb/node-api')
    const reader = await connection.runAndReadAll(sql)
    // Statements that change rows return a Count row, which is already in rowsChanged.
    const rows =
      reader.returnType === ResultReturnType.QUERY_RESULT ? reader.getRowObjectsJson() : []
    return { rows, affectedRows: reader.rowsChanged }
  }

  protected async *readBatches({ connection }: DuckDBClient, sql: string) {
    const result = await connection.stream(sql)
    try {
      yield* result.yieldRowObjectJson()
    } finally {
      // The connection refuses other queries while a result is open
      result.closeSync()
    }
  }

  async getDatabases(
    connectionId: string
  ): Promise<{ success: boolean; databases?: string[]; message: string }> {
    const result = await this.query(
      connectionId,
      `SELECT schema_name FROM duckdb_schemas()
       WHERE database_name = current_database() AND (NOT internal OR schema_name = 'main')
       ORDER BY schema_name`
    )
    if (!result.success) return { success: false, message: result.message }

    const databases = result.data!.map((row) => row.schema_name)
    return { success: true, databases, message: `Found ${databases.length} schemas` }
  }

  async getTables(
    connectionId: string,
    database = 'main'
  ): Promise<{ success: boolean; tables?: string[]; message: string }> {
    const result = await this.query(
      connectionId,
      `SELECT table_name FROM information_schema.tables
       WHERE table_catalog = current_database() AND table_schema = ${this.escapeValue(database)}
       ORDER BY table_name`
    )
    if (!result.success) return { success: false, message: result.message }

    const tables = result.data!.map((row) => row.table_name)
    return { success: true, tables, message: `Found ${tables.length} tables` }
  }

  async getTableSchema(
    connectionId: string,
    tableName: string,
    database = 'main'
  ): Promise<{ success: boolean; schema?: ColumnSchema[]; message: string }> {
    const table = this.escapeValue(tableName)
    const schemaName = this.escapeValue(database)

    const [columns, constraints] = await Promise.all([
      this.query(
        connectionId,
        `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_catalog = current_database()
           AND table_schema = ${schemaName} AND table_name = ${table}
         ORDER BY ordinal_position`
      ),
      this.query(
        connectionId,
        `SELECT constraint_column_names AS columns FROM duckdb_constraints()
         WHERE database_name = current_database()
           AND schema_name = ${schemaName} AND table_name = ${table}
           AND constraint_type = 'PRIMARY KEY'`
      )
    ])
    if (!columns.success) return { success: false, message: columns.message }
    if (!constraints.success) return { success: false, message: constraints.message }

    const primaryKeys: string[] = constraints.data![0]?.columns ?? []
    const schema = columns.data!.map((row) => ({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === 'YES',
      default: row.column_default ?? undefined,
      isPrimaryKey: primaryKeys.includes(row.column_name)
    }))
    return { success: true, schema, message: `Found ${schema.length} columns` }
  }

  protected overviewQueries(_connectionId: string, database = 'main'): OverviewQueries {
    const schema = this.escapeValue(database)
    return {
      columns: `SELECT c.table_name,
         c.column_name,
         c.data_type AS column_type,
         COALESCE(list_contains(k.constraint_column_names, c.column_name), false) AS is_primary_key
       FROM information_schema.columns c
       LEFT JOIN duckdb_constraints() k
         ON k.database_name = c.table_catalog AND k.schema_name = c.table_schema
         AND k.table_name = c.table_name AND k.constraint_type = 'PRIMARY KEY'
       WHERE c.table_catalog = current_database() AND c.table_schema = ${schema}
       ORDER BY c.table_name, c.ordinal_position`,
      references: `SELECT table_name,
         unnest(constraint_column_names) AS column_name,
         referenced_table AS target_table,
         unnest(referenced_column_names) AS target_column
       FROM duckdb_constraints()
       WHERE database_name = current_database() AND schema_name = ${schema}
         AND constraint_type = 'FOREIGN KEY'`
    }
  }

  protected detectQueryType(sql: string): QueryType {
    const queryType = super.detectQueryType(sql)
    if (queryType === QueryType.OTHER && /^\s*(FROM|SUMMARIZE|PIVOT|UNPIVOT|TABLE)\b/i.test(sql)) {
      return QueryType.SELECT
    }
    return queryType
  }

  protected qualifyTable(connectionId: string, table: string, database?: string): string {
    // Without the catalog, a schema named after the file is ambiguous.
    const catalog = this.connections.get(connectionId)?.client.catalog
    const qualified = super.qualifyTable(connectionId, table, database)
    return catalog ? `${this.escapeIdentifier(catalog)}.${qualified}` : qualified
  }
}
