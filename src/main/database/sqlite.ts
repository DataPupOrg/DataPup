import Database from 'better-sqlite3'
import { ExecutionResult, FileDatabaseManager } from './file'
import { ColumnSchema } from './interface'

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
