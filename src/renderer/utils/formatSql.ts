import { format, type SqlLanguage } from 'sql-formatter'

const LANGUAGES: Record<string, SqlLanguage> = {
  clickhouse: 'clickhouse',
  postgresql: 'postgresql',
  mysql: 'mysql',
  mariadb: 'mariadb',
  sqlite: 'sqlite',
  duckdb: 'duckdb'
}

/** Throws when the SQL cannot be parsed. */
export function formatSql(sql: string, databaseType = ''): string {
  return format(sql, {
    language: LANGUAGES[databaseType] ?? 'sql',
    keywordCase: 'preserve',
    tabWidth: 2
  })
}
