import { Monaco } from '@monaco-editor/react'
import { IntellisenseProvider } from './IntellisenseProvider'
import { ClickHouseIntellisenseProvider } from './adapters/ClickHouseIntellisenseProvider'
import { PostgreSQLIntellisenseProvider } from './adapters/PostgreSQLIntellisenseProvider'
import { MySQLIntellisenseProvider } from './adapters/MySQLIntellisenseProvider'
import { SQLiteIntellisenseProvider } from './adapters/SQLiteIntellisenseProvider'
import { DuckDBIntellisenseProvider } from './adapters/DuckDBIntellisenseProvider'
import type { IntellisenseOptions } from './types'

export function createIntellisenseProvider(
  monaco: Monaco,
  options: IntellisenseOptions
): IntellisenseProvider {
  switch (options.databaseType.toLowerCase()) {
    case 'clickhouse':
      return new ClickHouseIntellisenseProvider(monaco, options)
    case 'postgresql':
      return new PostgreSQLIntellisenseProvider(monaco, options)
    case 'mysql':
    case 'mariadb':
      return new MySQLIntellisenseProvider(monaco, options)
    case 'sqlite':
      return new SQLiteIntellisenseProvider(monaco, options)
    case 'duckdb':
      return new DuckDBIntellisenseProvider(monaco, options)
    default:
      throw new Error(`Unsupported database type: ${options.databaseType}`)
  }
}

export * from './types'
export { IntellisenseProvider } from './IntellisenseProvider'
