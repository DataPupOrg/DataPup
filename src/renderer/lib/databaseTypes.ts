interface ConnectionDefaults {
  host: string
  port: string
  database: string
  username: string
}

export interface DatabaseType {
  label: string
  icon: string
  color: 'blue' | 'green' | 'orange' | 'brown' | 'purple' | 'yellow' | 'gray'
  defaults: ConnectionDefaults
  secure?: { label: string; port?: string }
  /** Set for databases opened from a local file instead of a server. */
  fileExtensions?: string[]
  /** Whether a running query can be cancelled. */
  canCancel?: boolean
}

const FILE_DEFAULTS: ConnectionDefaults = { host: '', port: '', database: '', username: '' }

const DATABASE_TYPES: Record<string, DatabaseType> = {
  clickhouse: {
    label: 'ClickHouse',
    icon: '🔍',
    color: 'blue',
    defaults: { host: 'localhost', port: '8123', database: 'default', username: 'default' },
    secure: { label: 'HTTPS', port: '8443' },
    canCancel: true
  },
  postgresql: {
    label: 'PostgreSQL',
    icon: '🐘',
    color: 'green',
    defaults: { host: 'localhost', port: '5432', database: 'postgres', username: 'postgres' },
    secure: { label: 'SSL' },
    canCancel: true
  },
  mysql: {
    label: 'MySQL',
    icon: '🐬',
    color: 'orange',
    defaults: { host: 'localhost', port: '3306', database: '', username: 'root' },
    secure: { label: 'SSL/TLS' },
    canCancel: true
  },
  mariadb: {
    label: 'MariaDB',
    icon: '🦭',
    color: 'brown',
    defaults: { host: 'localhost', port: '3306', database: '', username: 'root' },
    secure: { label: 'SSL/TLS' },
    canCancel: true
  },
  sqlite: {
    label: 'SQLite',
    icon: '💾',
    color: 'purple',
    defaults: FILE_DEFAULTS,
    fileExtensions: ['db', 'db3', 'sqlite', 'sqlite3']
  },
  duckdb: {
    label: 'DuckDB',
    icon: '🦆',
    color: 'yellow',
    defaults: FILE_DEFAULTS,
    fileExtensions: ['duckdb', 'ddb', 'db']
  }
}

export function getDatabaseType(type: string): DatabaseType {
  return (
    DATABASE_TYPES[type.toLowerCase()] ?? {
      label: type,
      icon: '🗄️',
      color: 'gray',
      defaults: { host: 'localhost', port: '', database: '', username: '' }
    }
  )
}
