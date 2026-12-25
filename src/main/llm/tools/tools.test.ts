import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseManager } from '../../database/manager'
import { AITools } from '.'
import { QueryPerformanceAnalyzer } from './queryPerformanceAnalyzer'

const db = {
  queryReadOnly: vi.fn(),
  queryTable: vi.fn(),
  getSchemaOverview: vi.fn(),
  getTableSchema: vi.fn(),
  getConnectionInfo: vi.fn()
}

let tools: AITools
let analyzer: QueryPerformanceAnalyzer

beforeEach(() => {
  vi.resetAllMocks()
  db.queryReadOnly.mockResolvedValue({ success: true, message: 'ok', data: [] })
  tools = new AITools(db as unknown as DatabaseManager, 'c1', 'shop')
  analyzer = new QueryPerformanceAnalyzer(db as unknown as DatabaseManager)
})

const useDatabase = (type: string) => db.getConnectionInfo.mockReturnValue({ type })

describe('getSampleRows', () => {
  it('passes the table name as data instead of building SQL', async () => {
    await tools.getSampleRows('users; DROP TABLE users', 3)
    expect(db.queryTable).toHaveBeenCalledWith('c1', {
      database: 'shop',
      table: 'users; DROP TABLE users',
      limit: 3,
      skipTotal: true
    })
  })
})

describe('tables and columns', () => {
  const column = (name: string, type: string) => ({ name, type, isPrimaryKey: name === 'id' })

  beforeEach(() => {
    const tables = [
      { name: 'public.Users', columns: [column('id', 'int')], references: [] },
      { name: 'public.orders', columns: [column('user_id', 'int')], references: [] }
    ]
    db.getSchemaOverview.mockResolvedValue({ success: true, tables })
    db.getTableSchema.mockResolvedValue({ success: true, schema: [{ name: 'id' }] })
  })

  it('finds names in any case and reads the schema once', async () => {
    expect(await tools.searchTables('user')).toMatchObject({ tables: ['public.Users'] })
    expect(await tools.searchColumns('USER')).toMatchObject({
      columns: [{ table: 'public.orders', column: 'user_id', type: 'int' }]
    })
    expect(db.getSchemaOverview).toHaveBeenCalledOnce()
    expect(db.getSchemaOverview).toHaveBeenCalledWith('c1', 'shop')
  })

  it('accepts a table name without its schema', async () => {
    expect(await tools.getTableSchema('users')).toMatchObject({
      success: true,
      table: 'public.Users',
      primaryKey: ['id']
    })
  })

  it('suggests similar names for a table that does not exist', async () => {
    expect(await tools.getTableSchema('order')).toEqual({
      success: false,
      error: 'There is no table named order. Similar: public.orders'
    })
    expect(db.getTableSchema).not.toHaveBeenCalled()
  })

  it('passes on why the schema could not be read', async () => {
    db.getSchemaOverview.mockResolvedValue({
      success: false,
      message: 'Failed',
      error: 'No access'
    })
    expect(await tools.listTables()).toEqual({ success: false, error: 'No access' })
  })
})

describe('findQueryError', () => {
  const reject = (error: string) => ({ success: false, message: 'Failed', error })

  it('returns why the database rejects a query', async () => {
    useDatabase('sqlite')
    db.queryReadOnly.mockResolvedValueOnce(reject('no such column: x'))
    expect(await tools.findQueryError('-- Totals\nSELECT x FROM t;')).toBe('no such column: x')
    expect(db.queryReadOnly).toHaveBeenCalledWith('c1', 'EXPLAIN QUERY PLAN SELECT x FROM t')
  })

  it('stays quiet when the database rejects every query', async () => {
    useDatabase('postgresql')
    db.queryReadOnly.mockResolvedValue(reject('Finish the open transaction first'))
    expect(await tools.findQueryError('SELECT 1')).toBeUndefined()
  })

  it.each([
    'DELETE FROM users',
    '/* SELECT */ DELETE FROM users',
    'WITH gone AS (DELETE FROM users RETURNING *) SELECT * FROM gone',
    'SELECT 1; DROP TABLE users',
    'ANALYZE SELECT 1'
  ])('never sends %s', async (sql) => {
    expect(await tools.findQueryError(sql)).toBeUndefined()
    expect(db.queryReadOnly).not.toHaveBeenCalled()
  })
})

describe('analyzeQueryPerformance', () => {
  it('reads the metrics from a PostgreSQL plan', async () => {
    useDatabase('postgresql')
    const plan = { 'Actual Rows': 3, 'Plan Rows': 10, 'Total Cost': 1.5 }
    db.queryReadOnly.mockResolvedValue({
      success: true,
      data: [{ 'QUERY PLAN': [{ Plan: plan, 'Execution Time': 0.2 }] }]
    })

    const result = await analyzer.analyzeQueryPerformance('c1', 'SELECT * FROM t')
    expect(result.explainQuery).toBe('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM t')
    expect(result.analysis).toMatchObject({
      executionTimeMs: 0.2,
      actualRows: 3,
      estimatedRows: 10,
      estimatedCost: 1.5
    })
  })

  it('reads the cost from a MySQL plan', async () => {
    useDatabase('mysql')
    const plan = JSON.stringify({ query_block: { cost_info: { query_cost: '2.75' } } })
    db.queryReadOnly.mockResolvedValue({ success: true, data: [{ EXPLAIN: plan }] })
    const result = await analyzer.analyzeQueryPerformance('c1', 'SELECT 1')
    expect(result.analysis?.estimatedCost).toBe(2.75)
  })

  it.each(['DELETE FROM users', 'WITH gone AS (DELETE FROM users RETURNING *) SELECT * FROM gone'])(
    'does not execute %s',
    async (sql) => {
      useDatabase('postgresql')
      const result = await analyzer.analyzeQueryPerformance('c1', sql)
      expect(result.explainQuery).toBe(`EXPLAIN (FORMAT JSON) ${sql}`)
    }
  )

  it.each([
    'SELECT 1; DROP TABLE users',
    'ANALYZE DELETE FROM users',
    '(ANALYZE) DELETE FROM users'
  ])('refuses %s', async (sql) => {
    useDatabase('postgresql')
    expect((await analyzer.analyzeQueryPerformance('c1', sql)).success).toBe(false)
    expect(db.queryReadOnly).not.toHaveBeenCalled()
  })

  it('falls back to a plain EXPLAIN', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    useDatabase('mysql')
    db.queryReadOnly.mockResolvedValueOnce({
      success: false,
      message: '',
      error: 'no JSON support'
    })
    const result = await analyzer.analyzeQueryPerformance('c1', 'SELECT 1')
    expect(result).toMatchObject({ success: true, explainQuery: 'EXPLAIN SELECT 1' })
  })

  it('gives the model the plan once', async () => {
    useDatabase('sqlite')
    db.queryReadOnly.mockResolvedValue({ success: true, data: [{ detail: 'SCAN t' }] })
    const result = await tools.analyzeQueryPerformance('SELECT * FROM t')
    expect(JSON.stringify(result).match(/SCAN t/g)).toHaveLength(1)
  })
})
