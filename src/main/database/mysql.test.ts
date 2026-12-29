import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MySQLManager } from './mysql'

const client = {
  execute: vi.fn(),
  on: vi.fn(),
  query: vi.fn(),
  end: vi.fn(),
  beginTransaction: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn()
}

vi.mock('mysql2/promise', () => ({ createConnection: async () => client }))

const config = {
  type: 'mysql',
  host: 'localhost',
  port: 3306,
  database: 'shop',
  username: 'root',
  password: 'secret'
}

let manager: MySQLManager

beforeEach(async () => {
  vi.resetAllMocks()
  client.execute.mockResolvedValue([[], []])
  manager = new MySQLManager()
  await manager.connect(config, 'c1')
  client.execute.mockClear()
})

const executedSql = () => client.execute.mock.calls.map(([sql]) => sql)

describe('read-only connections', () => {
  beforeEach(async () => {
    await manager.connect({ ...config, readonly: true }, 'ro')
    client.execute.mockClear()
  })

  it('makes the server session read-only', () => {
    expect(manager.isReadOnly('ro')).toBe(true)
    expect(client.query).toHaveBeenCalledWith('SET SESSION TRANSACTION READ ONLY')
  })

  it('rejects writes and bulk changes before they reach the server', async () => {
    const query = await manager.query('ro', 'DELETE FROM users')
    const bulk = await manager.executeBulkOperations('ro', [
      { type: 'delete', table: 'users', primaryKey: { id: 1 } }
    ])
    expect(query.success).toBe(false)
    expect(bulk.success).toBe(false)
    expect(client.execute).not.toHaveBeenCalled()
  })

  it('forgets the flag on disconnect', async () => {
    await manager.disconnect('ro')
    expect(manager.isReadOnly('ro')).toBe(false)
  })
})

describe('queryTable', () => {
  it('quotes identifiers and escapes quotes and backslashes in values', async () => {
    await manager.queryTable('c1', {
      database: 'shop',
      table: 'odd`name',
      filters: [{ column: 'path', operator: '=', value: "C:\\it's" }],
      limit: 5
    })
    expect(executedSql()[0]).toBe(
      "SELECT * FROM `shop`.`odd``name` WHERE `path` = 'C:\\\\it''s' LIMIT 5"
    )
  })

  it('looks for the value anywhere in the column', async () => {
    await manager.queryTable('c1', {
      table: 'users',
      filters: [{ column: 'name', operator: 'LIKE', value: 'pie' }]
    })
    expect(executedSql()).toEqual(["SELECT * FROM `users` WHERE `name` LIKE '%pie%'"])
  })

  it('omits WHERE when no filter is complete', async () => {
    await manager.queryTable('c1', {
      database: 'shop',
      table: 'users',
      filters: [{ column: 'id', operator: 'BETWEEN', value: ['1'] }]
    })
    expect(executedSql()).toEqual(['SELECT * FROM `shop`.`users`'])
  })

  it('counts all matching rows when a page is requested', async () => {
    client.execute
      .mockResolvedValueOnce([[{ id: 3 }, { id: 4 }], []])
      .mockResolvedValueOnce([[{ total: 5 }], []])
    const result = await manager.queryTable('c1', {
      database: 'shop',
      table: 'users',
      filters: [{ column: 'id', operator: '>', value: 0 }],
      orderBy: [{ column: 'id', direction: 'asc' }],
      limit: 2,
      offset: 2
    })

    expect(executedSql()).toEqual([
      'SELECT * FROM `shop`.`users` WHERE `id` > 0 ORDER BY `id` ASC LIMIT 2 OFFSET 2',
      'SELECT COUNT(*) AS total FROM `shop`.`users` WHERE `id` > 0'
    ])
    expect(result).toMatchObject({ data: [{ id: 3 }, { id: 4 }], totalRows: 5, hasMore: true })
  })

  it('skips the count when the total is not needed', async () => {
    await manager.queryTable('c1', { table: 'users', limit: 5, skipTotal: true })
    expect(executedSql()).toEqual(['SELECT * FROM `users` LIMIT 5'])
  })
})

describe('getTableFullSchema', () => {
  it('derives keys from DESCRIBE output', async () => {
    client.execute.mockResolvedValueOnce([
      [
        { Field: 'id', Type: 'int', Null: 'NO', Default: null, Key: 'PRI' },
        { Field: 'email', Type: 'varchar(255)', Null: 'YES', Default: null, Key: 'UNI' }
      ],
      []
    ])
    const { schema } = await manager.getTableFullSchema('c1', 'users', 'shop')
    expect(schema?.primaryKeys).toEqual(['id'])
    expect(schema?.uniqueKeys).toEqual([['email']])
    expect(schema?.columns.map((column) => column.nullable)).toEqual([false, true])
  })
})

describe('executeBulkOperations', () => {
  it('builds statements from the operations the table view sends', async () => {
    client.execute.mockResolvedValue([{ affectedRows: 1 }])
    const result = await manager.executeBulkOperations('c1', [
      { type: 'insert', table: 'users', data: { id: 1, meta: { a: 1 } }, database: 'shop' },
      {
        type: 'update',
        table: 'users',
        primaryKey: { id: 1 },
        data: { name: 'x', note: undefined },
        database: 'shop'
      },
      { type: 'delete', table: 'users', primaryKey: { id: 1 }, database: 'shop' }
    ])

    expect(result.success).toBe(true)
    expect(client.execute.mock.calls).toEqual([
      ['INSERT INTO `shop`.`users` (`id`, `meta`) VALUES (?, ?)', [1, '{"a":1}']],
      ['UPDATE `shop`.`users` SET `name` = ?, `note` = ? WHERE `id` = ?', ['x', null, 1]],
      ['DELETE FROM `shop`.`users` WHERE `id` = ?', [1]]
    ])
    expect(client.commit).toHaveBeenCalledOnce()
  })

  it('leaves blank cells of a new row to the column defaults', async () => {
    client.execute.mockResolvedValue([{ affectedRows: 1 }])
    await manager.executeBulkOperations('c1', [
      { type: 'insert', table: 'users', data: { id: '', name: 'x' } },
      { type: 'insert', table: 'users', data: { id: '' } }
    ])
    expect(client.execute.mock.calls).toEqual([
      ['INSERT INTO `users` (`name`) VALUES (?)', ['x']],
      ['INSERT INTO `users` () VALUES ()', []]
    ])
  })

  it('compares long keys as text too, so they are not rounded', async () => {
    client.execute.mockResolvedValue([{ affectedRows: 1 }])
    const id = '9007199254740993'
    await manager.executeBulkOperations('c1', [
      { type: 'delete', table: 'users', primaryKey: { id } }
    ])
    expect(client.execute).toHaveBeenCalledWith(
      "DELETE FROM `users` WHERE `id` = ? AND TRIM(LEADING '0' FROM CAST(`id` AS CHAR)) = TRIM(LEADING '0' FROM ?)",
      [id, id]
    )
  })

  it('rolls back when an operation fails', async () => {
    client.execute.mockRejectedValueOnce(new Error('duplicate key'))
    const result = await manager.executeBulkOperations('c1', [
      { type: 'insert', table: 'users', data: { id: 1 } }
    ])
    expect(result.success).toBe(false)
    expect(result.results[0].error).toBe('duplicate key')
    expect(client.rollback).toHaveBeenCalledOnce()
    expect(client.commit).not.toHaveBeenCalled()
  })

  it('refuses to update or delete without a key', async () => {
    const result = await manager.executeBulkOperations('c1', [{ type: 'delete', table: 'users' }])
    expect(result.success).toBe(false)
    expect(client.execute).not.toHaveBeenCalled()
  })
})
