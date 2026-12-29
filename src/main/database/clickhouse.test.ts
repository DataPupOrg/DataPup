import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '@clickhouse/client'
import { ClickHouseManager } from './clickhouse'

const client = { query: vi.fn(), command: vi.fn(), close: vi.fn() }

vi.mock('@clickhouse/client', () => ({ createClient: vi.fn(() => client) }))

const config = {
  type: 'clickhouse',
  host: 'localhost',
  port: 8123,
  database: 'default',
  username: 'default',
  password: 'p@ss/#1'
}

let manager: ClickHouseManager

beforeEach(async () => {
  client.query.mockReset().mockResolvedValue({ json: async () => ({ data: [] }) })
  client.command.mockReset().mockResolvedValue({})
  manager = new ClickHouseManager()
  await manager.connect(config, 'c1')
  client.query.mockClear()
})

const lastCommand = () => client.command.mock.lastCall?.[0].query

describe('connect', () => {
  it('passes credentials separately so special characters survive', () => {
    expect(createClient).toHaveBeenLastCalledWith(
      expect.objectContaining({ url: 'http://localhost:8123', password: 'p@ss/#1' })
    )
  })

  it('reports its type in the connection info', () => {
    expect(manager.getConnectionInfo('c1')?.type).toBe('clickhouse')
  })
})

describe('query', () => {
  it('sends reads to query and writes to command', async () => {
    client.query.mockResolvedValueOnce({ json: async () => ({ data: [{ id: 1 }] }) })
    expect((await manager.query('c1', 'SELECT 1')).data).toEqual([{ id: 1 }])

    const result = await manager.query('c1', 'DROP TABLE t')
    expect(result.isDDL).toBe(true)
    expect(lastCommand()).toBe('DROP TABLE t')
  })

  it('reports an aborted query as cancelled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    client.query.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    expect((await manager.query('c1', 'SELECT 1', 's1')).message).toBe('Query was cancelled')
  })
})

describe('streamQuery', () => {
  const batch = (...names: string[]) => names.map((name) => ({ json: () => ({ name }) }))

  it('passes on every batch', async () => {
    client.query.mockResolvedValueOnce({ stream: () => [batch('bone', 'ball'), batch('stick')] })
    const names: string[] = []
    const onRows = async (rows: any[]) => void names.push(...rows.map((row) => row.name))
    await manager.streamQuery('c1', 'SELECT name FROM treats', onRows, 'e1')
    expect(names).toEqual(['bone', 'ball', 'stick'])
  })

  it('aborts the request when a batch cannot be saved', async () => {
    client.query.mockResolvedValueOnce({ stream: () => [batch('bone')] })
    const fail = () => Promise.reject(new Error('Disk full'))
    await expect(manager.streamQuery('c1', 'SELECT 1', fail, 'e1')).rejects.toThrow('Disk full')
    expect(client.query.mock.lastCall?.[0].abort_signal.aborted).toBe(true)
  })
})

describe('read-only connections', () => {
  it('asks the server to block writes', async () => {
    await manager.connect({ ...config, readonly: true }, 'ro')
    await manager.query('ro', 'SELECT 1')
    expect(client.query).toHaveBeenLastCalledWith(
      expect.objectContaining({ clickhouse_settings: { readonly: '2' } })
    )
  })
})

describe('identifiers', () => {
  it('escapes backticks and backslashes', async () => {
    await manager.getTableSchema('c1', 'a`b\\c', 'shop')
    expect(client.query.mock.lastCall?.[0].query).toBe('DESCRIBE `shop`.`a\\`b\\\\c`')
  })
})

describe('updateRow', () => {
  it('runs an ALTER TABLE mutation', async () => {
    const result = await manager.updateRow('c1', 'users', { id: 1 }, { path: "C:\\it's" }, 'db')
    expect(result).toMatchObject({ success: true, affectedRows: 1 })
    expect(lastCommand()).toBe("ALTER TABLE db.users UPDATE path = 'C:\\\\it''s' WHERE id = 1")
  })

  it('is rejected on a read-only connection', async () => {
    await manager.connect({ ...config, readonly: true }, 'ro')
    const result = await manager.updateRow('ro', 'users', { id: 1 }, { name: 'x' })
    expect(result.success).toBe(false)
    expect(client.command).not.toHaveBeenCalled()
  })
})

describe('getTables', () => {
  it('reads the name whatever the column is called', async () => {
    client.query.mockResolvedValueOnce({
      json: async () => ({ data: [{ name: 'a' }, { table: 'b' }, { other: 'c' }] })
    })
    expect((await manager.getTables('c1', 'db')).tables).toEqual(['a', 'b', 'c'])
  })
})
