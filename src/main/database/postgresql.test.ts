import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PostgreSQLManager } from './postgresql'

const client = {
  connect: vi.fn(),
  query: vi.fn(),
  end: vi.fn(),
  getTransactionStatus: vi.fn()
}

vi.mock('pg', () => ({
  Client: vi.fn(function () {
    return client
  })
}))

const config = {
  type: 'postgresql',
  host: 'localhost',
  port: 5432,
  database: 'shop',
  username: 'admin',
  password: 'secret'
}

let manager: PostgreSQLManager

beforeEach(async () => {
  client.connect.mockReset()
  client.end.mockReset()
  client.query.mockReset().mockResolvedValue({ rows: [], rowCount: 0 })
  client.getTransactionStatus.mockReset().mockReturnValue('I')
  manager = new PostgreSQLManager()
  await manager.connect(config, 'c1')
  client.query.mockClear()
})

const lastSql = () => client.query.mock.lastCall?.[0]

describe('read-only connections', () => {
  it('rejects writes locally and makes the server session read-only', async () => {
    await manager.connect({ ...config, readonly: true }, 'ro')
    expect(client.query).toHaveBeenCalledWith('SET default_transaction_read_only = on')

    client.query.mockClear()
    const result = await manager.query('ro', 'DELETE FROM users')
    expect(result.success).toBe(false)
    expect(manager.isReadOnly('ro')).toBe(true)
    expect(client.query).not.toHaveBeenCalled()
  })

  it('allows writes on other connections', async () => {
    expect((await manager.query('c1', 'DELETE FROM users')).success).toBe(true)
  })
})

describe('read-only transactions', () => {
  const statements = () => client.query.mock.calls.map(([query]) => query)
  const wrapped = [
    'BEGIN TRANSACTION READ ONLY',
    { text: 'SELECT 1', queryMode: 'extended' },
    'ROLLBACK'
  ]

  it('wraps every query on a read-only connection', async () => {
    await manager.connect({ ...config, readonly: true }, 'ro')
    client.query.mockClear()
    await manager.query('ro', 'SELECT 1')
    expect(statements()).toEqual(wrapped)
  })

  it('wraps queryReadOnly on a writable connection', async () => {
    await manager.queryReadOnly('c1', 'SELECT 1')
    expect(statements()).toEqual(wrapped)
  })

  it('leaves an open transaction alone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    client.getTransactionStatus.mockReturnValue('T')
    expect((await manager.queryReadOnly('c1', 'SELECT 1')).success).toBe(false)
    expect(client.query).not.toHaveBeenCalled()
  })

  it('reports the query error after rolling back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    client.query.mockImplementation(async (query) => {
      if (typeof query === 'object') throw new Error('cannot execute DELETE')
    })
    const result = await manager.queryReadOnly('c1', 'SELECT 1')
    expect(result.error).toBe('cannot execute DELETE')
    expect(statements()).toEqual(wrapped)
  })
})

describe('disconnect', () => {
  it('reports success and forgets the connection even if closing fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    client.end.mockRejectedValueOnce(new Error('already closed'))
    expect((await manager.disconnect('c1')).success).toBe(true)
    expect(manager.isConnected('c1')).toBe(false)
  })
})

describe('queryTable', () => {
  it('applies the same filter to the page and the total count', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [{ id: 1 }, { id: 2 }], rowCount: 2 })
      .mockResolvedValueOnce({ rows: [{ total: '5' }], rowCount: 1 })

    const result = await manager.queryTable('c1', {
      database: 'shop',
      table: 'sales.orders',
      filters: [{ column: 'state', operator: 'IN', value: ['new', 'paid'] }],
      limit: 2,
      offset: 2
    })

    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
      `SELECT * FROM "sales"."orders" WHERE "state" IN ('new', 'paid') LIMIT 2 OFFSET 2`,
      `SELECT COUNT(*) as total FROM "sales"."orders" WHERE "state" IN ('new', 'paid')`
    ])
    expect(result.totalRows).toBe(5)
    expect(result.hasMore).toBe(true)
  })
})

describe('row operations', () => {
  it('defaults to the public schema and quotes identifiers', async () => {
    await manager.updateRow('c1', 'users', { id: 1 }, { 'full name': "O'Brien" })
    expect(lastSql()).toBe(`UPDATE "public"."users" SET "full name" = 'O''Brien' WHERE "id" = 1`)
  })

  it('writes objects as JSON', async () => {
    await manager.insertRow('c1', 'users', { meta: { a: "it's" } })
    expect(lastSql()).toBe(`INSERT INTO "public"."users" ("meta") VALUES ('{"a":"it''s"}')`)
  })
})
