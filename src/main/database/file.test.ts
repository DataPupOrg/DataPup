import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { DuckDBInstance } from '@duckdb/node-api'
import { DuckDBManager } from './duckdb'
import { IN_MEMORY_PATH } from './file'
import { DatabaseManagerInterface, OnRows, QueryType, TableFilter } from './interface'
import { SQLiteManager } from './sqlite'

// npm install builds better-sqlite3 for Electron, so plain Node may be unable to load it.
function canLoadSQLite(): boolean {
  try {
    new Database(IN_MEMORY_PATH).close()
    return true
  } catch {
    return false
  }
}

const ID = 'test'

const config = (type: string, database: string, readonly = false) => ({
  type,
  host: '',
  port: 0,
  database,
  username: '',
  password: '',
  readonly
})

const createSQLiteFile = async (path: string) => {
  new Database(path).close()
}

const createDuckDBFile = async (path: string) => {
  ;(await DuckDBInstance.create(path)).closeSync()
}

let directory: string
let manager: DatabaseManagerInterface

const rows = async (sql: string) => {
  const result = await manager.query(ID, sql)
  expect(result.error).toBeUndefined()
  return result.data
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'datapup-'))
})

afterEach(async () => {
  await manager.cleanup()
  rmSync(directory, { recursive: true })
})

describe.each([
  {
    type: 'sqlite',
    create: () => new SQLiteManager(),
    createFile: createSQLiteFile,
    available: canLoadSQLite()
  },
  {
    type: 'duckdb',
    create: () => new DuckDBManager(),
    createFile: createDuckDBFile,
    available: true
  }
])('$type', ({ type, create, createFile, available }) => {
  describe.skipIf(!available)('manager', () => {
    beforeEach(async () => {
      manager = create()
      const result = await manager.connect(config(type, IN_MEMORY_PATH), ID)
      expect(result.success).toBe(true)
      await rows(`CREATE TABLE "user list" (
        id INTEGER PRIMARY KEY, name VARCHAR DEFAULT 'anonymous', big BIGINT, "odd""name" VARCHAR
      )`)
      await rows(`INSERT INTO "user list" (id, name, big) VALUES
        (1, 'Ada', 9007199254740993), (2, 'O''Brien', 2), (3, NULL, 3)`)
    })

    it('describes all tables with keys and links', async () => {
      await rows(
        'CREATE TABLE notes (id INTEGER PRIMARY KEY, owner INTEGER REFERENCES "user list" (id))'
      )
      const { tables } = await manager.getSchemaOverview(ID)
      expect(tables?.map((table) => table.name)).toEqual(['notes', 'user list'])
      expect(tables?.[0]).toEqual({
        name: 'notes',
        columns: [
          { name: 'id', type: 'INTEGER', isPrimaryKey: true },
          { name: 'owner', type: 'INTEGER', isPrimaryKey: false }
        ],
        references: [{ column: 'owner', table: 'user list', targetColumn: 'id' }]
      })
    })

    it('reports the query type and affected rows', async () => {
      const update = await manager.query(ID, `UPDATE "user list" SET big = 0 WHERE id > 1`)
      expect(update).toMatchObject({ success: true, data: [], isDML: true, affectedRows: 2 })

      const create = await manager.query(ID, '-- note\nCREATE TABLE other (id INTEGER)')
      expect(create).toMatchObject({ success: true, queryType: QueryType.DDL, isDDL: true })
    })

    it('returns errors instead of throwing', async () => {
      const result = await manager.query(ID, 'SELECT * FROM missing')
      expect(result.success).toBe(false)
      expect(result.error).toContain('missing')
    })

    it('keeps integers above 2^53 exact', async () => {
      expect(await rows('SELECT big FROM "user list" WHERE id = 1')).toEqual([
        { big: '9007199254740993' }
      ])
    })

    describe('exports', () => {
      const read = async (source: (onRows: OnRows) => Promise<void>) => {
        const all: Record<string, any>[] = []
        await source(async (batch) => void all.push(...batch))
        return all
      }

      it('reads every matching row in order, with the values of the table view', async () => {
        const values = Array.from({ length: 2500 }, (_, i) => `(${i + 10}, 'treat', ${i})`)
        await rows(`INSERT INTO "user list" (id, name, big) VALUES ${values.join(', ')}`)
        const options = {
          table: 'user list',
          filters: [{ column: 'id', operator: '!=', value: '2' } as TableFilter],
          orderBy: [{ column: 'id', direction: 'desc' as const }]
        }
        const all = await read((onRows) => manager.streamTable(ID, options, onRows, 'e1'))
        expect(all).toHaveLength(2502)
        expect(all.at(-1)).toMatchObject({ id: 1, big: '9007199254740993' })
        const page = await manager.queryTable(ID, { ...options, limit: 3 })
        expect(all.slice(0, 3)).toEqual(page.data)
      })

      it('makes other queries wait instead of losing rows', async () => {
        await rows(`INSERT INTO "user list" (id)
          WITH RECURSIVE n(i) AS (SELECT 10 UNION ALL SELECT i + 1 FROM n WHERE i < 6000) SELECT i FROM n`)
        let other: Promise<unknown> | undefined
        let count = 0
        await manager.streamQuery(
          ID,
          'SELECT * FROM "user list"',
          async (batch) => {
            other ??= rows('DELETE FROM "user list"')
            await new Promise((resolve) => setTimeout(resolve, 1))
            count += batch.length
          },
          'e1'
        )
        expect(count).toBe(5994)
        await other
        expect(await rows('SELECT * FROM "user list"')).toEqual([])
      })

      it('can be used again after an export that failed', async () => {
        const fail = () => Promise.reject(new Error('Disk full'))
        const sql = 'SELECT * FROM "user list"'
        await expect(manager.streamQuery(ID, sql, fail, 'e1')).rejects.toThrow('Disk full')
        const missing = manager.streamQuery(ID, 'SELECT * FROM missing', async () => {}, 'e2')
        await expect(missing).rejects.toThrow(/missing/)
        const write = manager.streamQuery(ID, 'DELETE FROM "user list"', async () => {}, 'e3')
        await expect(write).rejects.toThrow(/not allowed/)
        expect(await rows(sql)).toHaveLength(3)
      })
    })

    it('lists databases, tables and columns', async () => {
      await rows('CREATE VIEW names AS SELECT name FROM "user list"')

      expect((await manager.getDatabases(ID)).databases).toEqual(['main'])
      expect((await manager.getTables(ID, 'main')).tables).toEqual(['names', 'user list'])

      const { schema } = await manager.getTableFullSchema(ID, 'user list', 'main')
      expect(schema!.primaryKeys).toEqual(['id'])
      expect(schema!.columns.map((column) => column.name)).toEqual([
        'id',
        'name',
        'big',
        'odd"name'
      ])
      expect(schema!.columns[0]).toMatchObject({ nullable: false, isPrimaryKey: true })
      expect(schema!.columns[1]).toMatchObject({ nullable: true, default: "'anonymous'" })
    })

    it('filters, sorts and paginates tables', async () => {
      const query = async (options: object) => {
        const result = await manager.queryTable(ID, {
          database: 'main',
          table: 'user list',
          ...options
        })
        expect(result.error).toBeUndefined()
        return { ...result, ids: result.data!.map((row) => row.id) }
      }

      const page = await query({
        orderBy: [{ column: 'id', direction: 'desc' }],
        limit: 2,
        offset: 0
      })
      expect(page).toMatchObject({ ids: [3, 2], totalRows: 3, hasMore: true })

      const filter = async (column: string, operator: string, value?: unknown) =>
        (await query({ filters: [{ column, operator, value }] })).ids
      expect(await filter('id', '=', '2')).toEqual([2])
      expect(await filter('id', 'LIKE', '3')).toEqual([3])
      expect(await filter('name', 'LIKE', "O'B")).toEqual([2])
      expect(await filter('name', 'IS NULL')).toEqual([3])
      expect(await filter('id', 'BETWEEN', ['1', '2'])).toEqual([1, 2])
      expect(await filter('id', 'NOT IN', ['1', '2'])).toEqual([3])
    })

    it('inserts, updates and deletes rows', async () => {
      const target = { table: 'user list', database: 'main' }
      const result = await manager.executeBulkOperations(ID, [
        { type: 'insert', ...target, data: { id: '4', name: '', big: null, 'odd"name': '' } },
        { type: 'update', ...target, primaryKey: { id: 2 }, data: { 'odd"name': "it's" } },
        { type: 'delete', ...target, primaryKey: { id: 3 } }
      ])

      expect(result.success).toBe(true)
      expect(
        await rows('SELECT id, name, "odd""name" AS odd FROM "user list" ORDER BY id')
      ).toEqual([
        { id: 1, name: 'Ada', odd: null },
        { id: 2, name: "O'Brien", odd: "it's" },
        { id: 4, name: 'anonymous', odd: null }
      ])
    })

    it('rolls back every change when one fails', async () => {
      const target = { table: 'user list', database: 'main' }
      const result = await manager.executeBulkOperations(ID, [
        { type: 'delete', ...target, primaryKey: { id: 1 } },
        { type: 'insert', ...target, data: { id: 2 } }
      ])

      expect(result.success).toBe(false)
      expect(await rows('SELECT id FROM "user list" ORDER BY id')).toHaveLength(3)
    })

    it('refuses to change rows without a primary key', async () => {
      await expect(manager.deleteRow(ID, 'user list', {}, 'main')).rejects.toThrow('primary key')
    })
  })

  describe.skipIf(!available)('files', () => {
    beforeEach(() => {
      manager = create()
    })

    it('explains a missing path or file', async () => {
      expect((await manager.connect(config(type, ' '), ID)).message).toContain('Choose a')

      const missing = join(directory, 'missing.db')
      expect((await manager.connect(config(type, missing), ID)).message).toBe(
        `File not found: ${missing}`
      )
    })

    it('rejects files of another format', async () => {
      const path = join(directory, 'notes.txt')
      writeFileSync(path, 'not a database, just some text that is long enough'.repeat(100))

      expect((await manager.connect(config(type, path), ID)).success).toBe(false)
      expect(manager.isConnected(ID)).toBe(false)
    })

    it('refuses read-only in-memory databases', async () => {
      expect((await manager.connect(config(type, IN_MEMORY_PATH, true), ID)).success).toBe(false)
    })

    it('blocks writes on read-only connections', async () => {
      const path = join(directory, 'app.db')
      await createFile(path)
      expect((await manager.connect(config(type, path), ID)).success).toBe(true)
      await rows('CREATE TABLE t (id INTEGER)')
      await manager.disconnect(ID)

      expect((await manager.connect(config(type, path, true), ID)).success).toBe(true)
      expect(manager.isReadOnly(ID)).toBe(true)
      expect(await rows('/* note */ SELECT * FROM t')).toEqual([])
      for (const sql of [
        'INSERT INTO t VALUES (1)',
        'WITH x AS (SELECT 1) INSERT INTO t SELECT 1'
      ]) {
        expect((await manager.query(ID, sql)).success).toBe(false)
      }
      expect(await rows('SELECT * FROM t')).toEqual([])
    })
  })
})

describe('duckdb', () => {
  it('reads a schema that shares its name with the file', async () => {
    manager = new DuckDBManager()
    const path = join(directory, 'sales.duckdb')
    await createDuckDBFile(path)
    await manager.connect(config('duckdb', path), ID)
    await rows('CREATE SCHEMA sales')
    await rows('CREATE TABLE sales.sales.orders (id INTEGER)')

    expect((await manager.getDatabases(ID)).databases).toEqual(['main', 'sales'])
    expect((await manager.getTables(ID, 'sales')).tables).toEqual(['orders'])
    const result = await manager.queryTable(ID, { database: 'sales', table: 'orders' })
    expect(result).toMatchObject({ success: true, data: [] })
  })

  it('keeps read-only connections away from other files', async () => {
    manager = new DuckDBManager()
    const path = join(directory, 'app.duckdb')
    const secret = join(directory, 'secret.txt')
    const output = join(directory, 'out.csv')
    await createDuckDBFile(path)
    writeFileSync(secret, 'secret')
    await manager.connect(config('duckdb', path), ID)
    await rows('CREATE TABLE t AS SELECT 1 AS id')
    await manager.disconnect(ID)

    expect((await manager.connect(config('duckdb', path, true), ID)).success).toBe(true)
    for (const sql of [
      `SELECT * FROM read_text('${secret}')`,
      `SELECT 1; COPY (SELECT 1) TO '${output}'`,
      `SELECT 1; ATTACH '${output}' AS other`,
      `SELECT 1; SET enable_external_access = true`
    ]) {
      expect((await manager.query(ID, sql)).success, sql).toBe(false)
    }
    expect(existsSync(output)).toBe(false)
    expect(await rows('SELECT * FROM t')).toEqual([{ id: 1 }])
  })
})

describe.skipIf(!canLoadSQLite())('sqlite', () => {
  it('compares numbers in view columns that have no declared type', async () => {
    manager = new SQLiteManager()
    await manager.connect(config('sqlite', IN_MEMORY_PATH), ID)
    await rows('CREATE TABLE sales (day TEXT, amount REAL)')
    await rows("INSERT INTO sales VALUES ('2025-01-01', 5), ('2026-01-01', 90)")
    await rows(
      `CREATE VIEW yearly AS SELECT strftime('%Y', day) AS year, SUM(amount) AS total
       FROM sales GROUP BY year`
    )

    const years = async (
      column: string,
      operator: TableFilter['operator'],
      value: string | string[]
    ) => {
      const filters = [{ column, operator, value }]
      const result = await manager.queryTable(ID, { database: 'main', table: 'yearly', filters })
      return result.data!.map((row) => row.year)
    }
    expect(await years('total', '>', '10')).toEqual(['2026'])
    expect(await years('total', '<', '10')).toEqual(['2025'])
    expect(await years('total', 'BETWEEN', ['1', '9.5'])).toEqual(['2025'])
    expect(await years('year', '=', '2026')).toEqual(['2026'])
  })
})
