import Database from 'better-sqlite3'
import { ExecutionResult, FileDatabaseManager } from './file'
import { BATCH_SIZE, ColumnSchema, OverviewQueries, TableFilter } from './interface'

const NUMBER_PATTERN = /^-?\d{1,15}(\.\d+)?$/

export class SQLiteManager extends FileDatabaseManager<Database.Database> {
  protected readonly type = 'sqlite'
  protected readonly label = 'SQLite'

  protected async open(path: string, readonly: boolean): Promise<Database.Database> {
    const client = new Database(path, { readonly })
    try {
      // SQLite opens any file and only checks the header on the first read.
      client.prepare('SELECT COUNT(*) FROM sqlite_master').get()
    } catch (error) {
      client.close()
      throw error
    }
    // Read integers as BigInt so values above 2^53 are not rounded.
    return client.defaultSafeIntegers()
  }

  protected close(client: Database.Database): void {
    client.close()
  }

  protected async execute(client: Database.Database, sql: string): Promise<ExecutionResult> {
    const statement = client.prepare(sql)
    if (!statement.reader) {
      return { rows: [], affectedRows: statement.run().changes }
    }
    const rows = statement.all() as Record<string, unknown>[]
    return { rows: rows.map(convertBigInts), affectedRows: 0 }
  }

  protected async *readBatches(client: Database.Database, sql: string) {
    let batch: Record<string, unknown>[] = []
    for (const row of client.prepare(sql).iterate() as Iterable<Record<string, unknown>>) {
      batch.push(convertBigInts(row))
      if (batch.length === BATCH_SIZE) {
        yield batch
        batch = []
      }
    }
    yield batch
  }

  async getDatabases(
    connectionId: string
  ): Promise<{ success: boolean; databases?: string[]; message: string }> {
    const result = await this.query(connectionId, 'PRAGMA database_list')
    if (!result.success) return { success: false, message: result.message }

    const databases = result.data!.map((row) => row.name)
    return { success: true, databases, message: `Found ${databases.length} databases` }
  }

  async getTables(
    connectionId: string,
    database = 'main'
  ): Promise<{ success: boolean; tables?: string[]; message: string }> {
    const result = await this.query(
      connectionId,
      `SELECT name FROM ${this.escapeIdentifier(database)}.sqlite_master
       WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
       ORDER BY name`
    )
    if (!result.success) return { success: false, message: result.message }

    const tables = result.data!.map((row) => row.name)
    return { success: true, tables, message: `Found ${tables.length} tables` }
  }

  async getTableSchema(
    connectionId: string,
    tableName: string,
    database = 'main'
  ): Promise<{ success: boolean; schema?: ColumnSchema[]; message: string }> {
    // Unlike table_info, table_xinfo also lists generated columns. Hidden value 1 marks
    // internal columns of virtual tables, which SELECT * leaves out.
    const result = await this.query(
      connectionId,
      `PRAGMA ${this.escapeIdentifier(database)}.table_xinfo(${this.escapeIdentifier(tableName)})`
    )
    if (!result.success) return { success: false, message: result.message }

    const schema = result
      .data!.filter((row) => row.hidden !== 1)
      .map((row) => ({
        name: row.name,
        type: row.type,
        nullable: row.notnull === 0 && row.pk === 0,
        default: row.dflt_value ?? undefined,
        isPrimaryKey: row.pk > 0
      }))
    return { success: true, schema, message: `Found ${schema.length} columns` }
  }

  protected overviewQueries(_connectionId: string, database = 'main'): OverviewQueries {
    const schema = this.escapeValue(database)
    const tables = `${this.escapeIdentifier(database)}.sqlite_master`
    return {
      columns: `SELECT t.name AS table_name,
         c.name AS column_name,
         c.type AS column_type,
         c.pk > 0 AS is_primary_key
       FROM ${tables} t JOIN pragma_table_xinfo(t.name, ${schema}) c
       WHERE t.type IN ('table', 'view') AND t.name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
         AND c.hidden <> 1
       ORDER BY t.name, c.cid`,
      references: `SELECT t.name AS table_name,
         k."from" AS column_name,
         k."table" AS target_table,
         k."to" AS target_column
       FROM ${tables} t JOIN pragma_foreign_key_list(t.name, ${schema}) k
       WHERE t.type = 'table'`
    }
  }

  // View columns can lack a declared type, and SQLite then never matches a
  // number against text. Filter values arrive as text, so compare by stored type.
  protected buildWhereClause(filter: TableFilter): string {
    const clause = super.buildWhereClause(filter)
    const values = Array.isArray(filter.value) ? filter.value : [filter.value]
    const comparesNumbers = values.every(
      (value) => typeof value === 'string' && NUMBER_PATTERN.test(value)
    )
    if (!clause || !comparesNumbers || /NULL|LIKE/.test(filter.operator)) return clause

    const numbers = values.map(Number)
    const value = Array.isArray(filter.value) ? numbers : numbers[0]
    const numericClause = super.buildWhereClause({ ...filter, value })
    const type = `typeof(${this.escapeIdentifier(filter.column)})`
    return `CASE WHEN ${type} IN ('integer', 'real') THEN ${numericClause} ELSE ${clause} END`
  }

  protected escapeValue(value: any): string {
    if (value instanceof Uint8Array) {
      return `x'${Buffer.from(value).toString('hex')}'`
    }
    return super.escapeValue(value)
  }
}

function convertBigInts(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      typeof value === 'bigint' ? toNumberOrString(value) : value
    ])
  )
}

function toNumberOrString(value: bigint): number | string {
  const number = Number(value)
  return Number.isSafeInteger(number) ? number : value.toString()
}
