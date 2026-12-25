import { DatabaseManagerInterface } from './interface'
import { ClickHouseManager } from './clickhouse'
import { PostgreSQLManager } from './postgresql'
import { MySQLManager } from './mysql'
import { MariaDBManager } from './mariadb'
import { SQLiteManager } from './sqlite'
import { DuckDBManager } from './duckdb'

class DatabaseManagerFactory {
  private managers: Map<string, DatabaseManagerInterface> = new Map()

  constructor() {
    // Initialize managers for supported database types
    this.managers.set('clickhouse', new ClickHouseManager())
    this.managers.set('postgresql', new PostgreSQLManager())
    this.managers.set('mysql', new MySQLManager())
    this.managers.set('mariadb', new MariaDBManager())
    this.managers.set('sqlite', new SQLiteManager())
    this.managers.set('duckdb', new DuckDBManager())
  }

  getManager(databaseType: string): DatabaseManagerInterface | null {
    return this.managers.get(databaseType.toLowerCase()) || null
  }

  getSupportedTypes(): string[] {
    return Array.from(this.managers.keys())
  }

  isSupported(databaseType: string): boolean {
    return this.managers.has(databaseType.toLowerCase())
  }
}

export { DatabaseManagerFactory }
