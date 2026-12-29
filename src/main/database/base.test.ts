import { beforeEach, describe, expect, it } from 'vitest'
import { BaseDatabaseManager, parseJson } from './base'
import { DatabaseCapabilities, QueryResult, QueryType, TableFilter } from './interface'

class FakeManager extends BaseDatabaseManager {
  queries: string[] = []
  failOn?: RegExp
  transactions = true

  async query(_connectionId: string, sql: string): Promise<QueryResult> {
    this.queries.push(sql)
    return this.failOn?.test(sql)
      ? { success: false, message: 'failed', error: 'boom' }
      : { success: true, message: 'ok', data: [] }
  }

  getCapabilities(): DatabaseCapabilities {
    return {
      supportsTransactions: this.transactions,
      supportsBatchOperations: true,
      supportsReturning: false,
      supportsUpsert: false,
      supportsSchemas: false,
      requiresPrimaryKey: false
    }
  }

  protected tableSelect() {
    return 'table'
  }

  protected async streamRows(_connectionId: string, sql: string) {
    this.queries.push(sql)
  }

  protected overviewQueries() {
    return { columns: 'columns', references: 'references' }
  }

  async connect() {
    return { success: true, message: '' }
  }
  async disconnect() {
    return { success: true, message: '' }
  }
  async getDatabases() {
    return { success: true, message: '' }
  }
  async getTables() {
    return { success: true, message: '' }
  }
  async getTableSchema() {
    return { success: true, message: '' }
  }
  async getTableFullSchema() {
    return { success: true, message: '' }
  }
  async cleanup() {}

  markReadOnly(connectionId: string) {
    this.readonlyConnections.add(connectionId)
  }
  typeOf(sql: string) {
    return this.detectQueryType(sql)
  }
  validate(sql: string) {
    return this.validateReadOnlyQuery('c1', sql)
  }
  where(filter: TableFilter) {
    return this.buildWhereClause(filter)
  }
}

let manager: FakeManager

beforeEach(() => {
  manager = new FakeManager()
})

describe('detectQueryType', () => {
  it.each([
    ['  select 1', QueryType.SELECT],
    ['WITH a AS (SELECT 1) SELECT * FROM a', QueryType.SELECT],
    ['insert into t values (1)', QueryType.INSERT],
    ['UPDATE t SET a = 1', QueryType.UPDATE],
    ['DELETE FROM t', QueryType.DELETE],
    ['TRUNCATE t', QueryType.DDL],
    ['DESCRIBE t', QueryType.SYSTEM],
    ['GRANT ALL ON t TO u', QueryType.OTHER]
  ])('%s -> %s', (sql, expected) => expect(manager.typeOf(sql)).toBe(expected))
})

describe('validateReadOnlyQuery', () => {
  it('allows writes on a normal connection', () => {
    expect(manager.validate('DELETE FROM t').valid).toBe(true)
  })

  it('allows only reads on a read-only connection', () => {
    manager.markReadOnly('c1')
    expect(manager.validate('SELECT 1').valid).toBe(true)
    expect(manager.validate('SHOW TABLES').valid).toBe(true)
    expect(manager.validate('DELETE FROM t').valid).toBe(false)
    expect(manager.validate('DROP TABLE t').valid).toBe(false)
  })
})

describe('buildWhereClause', () => {
  it.each<[TableFilter, string]>([
    [{ column: 'a', operator: '=', value: "O'Brien" }, `"a" = 'O''Brien'`],
    [{ column: 'a', operator: '>', value: 5 }, '"a" > 5'],
    [{ column: 'a', operator: 'LIKE', value: 'x' }, `"a" LIKE '%x%'`],
    [{ column: 'a', operator: 'IN', value: [1, 2] }, '"a" IN (1, 2)'],
    [{ column: 'a', operator: 'BETWEEN', value: [1, 9] }, '"a" BETWEEN 1 AND 9'],
    [{ column: 'a', operator: 'BETWEEN', value: [1] }, ''],
    [{ column: 'a', operator: 'IS NULL' }, '"a" IS NULL'],
    [{ column: 'a', operator: '=' }, '']
  ])('%o', (filter, expected) => expect(manager.where(filter)).toBe(expected))
})

describe('queryTable', () => {
  it('combines filters, ordering and paging', async () => {
    await manager.queryTable('c1', {
      database: 'db',
      table: 'users',
      filters: [
        { column: 'age', operator: '>=', value: 18 },
        { column: 'name', operator: '=' }
      ],
      orderBy: [{ column: 'id', direction: 'desc' }],
      limit: 10,
      offset: 20
    })
    expect(manager.queries).toEqual([
      'SELECT * FROM "db"."users" WHERE "age" >= 18 ORDER BY "id" DESC LIMIT 10 OFFSET 20'
    ])
  })
})

describe('row operations', () => {
  it('escapes inserted values by type', async () => {
    await manager.insertRow('c1', 't', { a: "it's", b: '', c: { x: 1 }, d: true, e: 2 }, 'db')
    expect(manager.queries[0]).toBe(
      `INSERT INTO db.t (a, b, c, d, e) VALUES ('it''s', NULL, '{"x":1}', 1, 2)`
    )
  })

  it('matches every primary key column on update and delete', async () => {
    await manager.updateRow('c1', 't', { id: 1, region: 'eu' }, { name: 'x' })
    await manager.deleteRow('c1', 't', { id: 1, region: 'eu' })
    expect(manager.queries).toEqual([
      "UPDATE t SET name = 'x' WHERE id = 1 AND region = 'eu'",
      "DELETE FROM t WHERE id = 1 AND region = 'eu'"
    ])
  })
})

describe('executeBulkOperations', () => {
  const operations = [
    { type: 'insert' as const, table: 't', data: { id: 1 } },
    { type: 'update' as const, table: 't', primaryKey: { id: 1 }, data: { a: 2 } },
    { type: 'delete' as const, table: 't', where: { id: 1 } }
  ]

  it('commits when every operation succeeds', async () => {
    const result = await manager.executeBulkOperations('c1', operations)
    expect(result.success).toBe(true)
    expect(result.results).toHaveLength(3)
    expect(manager.queries[0]).toBe('BEGIN TRANSACTION')
    expect(manager.queries.at(-1)).toBe('COMMIT')
  })

  it('stops and rolls back at the first failure', async () => {
    manager.failOn = /^UPDATE/
    const result = await manager.executeBulkOperations('c1', operations)
    expect(result.success).toBe(false)
    expect(result.results).toHaveLength(2)
    expect(manager.queries.at(-1)).toBe('ROLLBACK')
  })

  it('reports a failed commit without applying the operations again', async () => {
    manager.failOn = /^COMMIT/
    const result = await manager.executeBulkOperations('c1', operations)
    expect(result.success).toBe(false)
    expect(manager.queries.filter((sql) => sql.startsWith('INSERT'))).toHaveLength(1)
  })

  it.each([
    ['are not supported', (m: FakeManager) => (m.transactions = false)],
    ['cannot be started', (m: FakeManager) => (m.failOn = /^BEGIN/)]
  ])('runs the operations with a warning when transactions %s', async (_name, setup) => {
    setup(manager)
    const result = await manager.executeBulkOperations('c1', operations)
    expect(result.success).toBe(true)
    expect(result.warning).toBeDefined()
    expect(manager.queries).not.toContain('COMMIT')
  })
})

describe('parseJson', () => {
  it.each(['12345678901234567890', '{"a": [0.12345678901234567891]}'])(
    'keeps %s as text',
    (text) => {
      expect(parseJson(text)).toBe(text)
    }
  )

  it.each(['{"id": "12345678901234567890"}', '[0.12345678901234568, -1.5e3]', '"a \\" 1"', 'null'])(
    'reads %s',
    (text) => {
      expect(parseJson(text)).toEqual(JSON.parse(text))
    }
  )
})
