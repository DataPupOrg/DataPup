import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseManager } from '../../database/manager'
import { AITools } from '.'

const db = {
  queryReadOnly: vi.fn(),
  queryTable: vi.fn(),
  getTables: vi.fn(),
  getTableSchema: vi.fn(),
  getConnectionInfo: vi.fn()
}

let tools: AITools

beforeEach(() => {
  vi.resetAllMocks()
  db.queryReadOnly.mockResolvedValue({ success: true, message: 'ok', data: [] })
  tools = new AITools(db as unknown as DatabaseManager)
})

const useDatabase = (type: string) => db.getConnectionInfo.mockReturnValue({ type })

describe('getSampleRows', () => {
  it('passes the table name as data instead of building SQL', async () => {
    await tools.getSampleRows('c1', 'shop', 'users; DROP TABLE users', 3)
    expect(db.queryTable).toHaveBeenCalledWith('c1', {
      database: 'shop',
      table: 'users; DROP TABLE users',
      limit: 3,
      skipTotal: true
    })
  })
})

describe('search', () => {
  beforeEach(() => {
    db.getTables.mockResolvedValue({ success: true, message: 'ok', tables: ['Users', 'orders'] })
  })

  it('matches table names in any case', async () => {
    expect((await tools.searchTables('c1', 'user')).tables).toEqual(['Users'])
  })

  it('matches column names across tables', async () => {
    db.getTableSchema.mockImplementation(async (_id: string, table: string) => ({
      success: true,
      message: 'ok',
      schema: table === 'orders' ? [{ name: 'user_id', type: 'int' }] : [{ name: 'email' }]
    }))
    expect((await tools.searchColumns('c1', 'USER')).columns).toEqual([
      { table: 'orders', column: 'user_id', type: 'int' }
    ])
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

    const result = await tools.analyzeQueryPerformance('c1', 'SELECT * FROM t')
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
    const result = await tools.analyzeQueryPerformance('c1', 'SELECT 1')
    expect(result.analysis?.estimatedCost).toBe(2.75)
  })

  it.each(['DELETE FROM users', 'WITH gone AS (DELETE FROM users RETURNING *) SELECT * FROM gone'])(
    'does not execute %s',
    async (sql) => {
      useDatabase('postgresql')
      const result = await tools.analyzeQueryPerformance('c1', sql)
      expect(result.explainQuery).toBe(`EXPLAIN (FORMAT JSON) ${sql}`)
    }
  )

  it.each([
    'SELECT 1; DROP TABLE users',
    'ANALYZE DELETE FROM users',
    '(ANALYZE) DELETE FROM users'
  ])('refuses %s', async (sql) => {
    useDatabase('postgresql')
    expect((await tools.analyzeQueryPerformance('c1', sql)).success).toBe(false)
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
    const result = await tools.analyzeQueryPerformance('c1', 'SELECT 1')
    expect(result).toMatchObject({ success: true, explainQuery: 'EXPLAIN SELECT 1' })
  })
})
