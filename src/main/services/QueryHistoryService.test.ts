import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QueryHistoryService, { QueryHistoryEntry } from './QueryHistoryService'

const paths = vi.hoisted(() => ({ userData: '' }))
const sqlite = vi.hoisted(() => process.getBuiltinModule?.('node:sqlite'))

vi.mock('electron', () => ({ app: { getPath: () => paths.userData } }))

// better-sqlite3 is compiled for Electron, so the tests use the SQLite built into Node
vi.mock('better-sqlite3', () => ({
  default: class {
    private db = new sqlite!.DatabaseSync(':memory:')
    pragma(statement: string) {
      this.db.exec(`PRAGMA ${statement}`)
    }
    exec(sql: string) {
      this.db.exec(sql)
    }
    prepare(sql: string) {
      return this.db.prepare(sql)
    }
    close() {
      this.db.close()
    }
  }
}))

const entry: QueryHistoryEntry = {
  connectionId: 'c1',
  connectionType: 'mysql',
  connectionName: 'Local',
  query: 'SELECT 1',
  executionTime: 10,
  rowCount: 0,
  success: true
}

describe.skipIf(!sqlite)('QueryHistoryService', () => {
  let service: QueryHistoryService

  beforeEach(() => {
    paths.userData = mkdtempSync(join(tmpdir(), 'datapup-'))
    service = new QueryHistoryService()
  })

  afterEach(() => {
    service.close()
    rmSync(paths.userData, { recursive: true })
  })

  it('stores an entry, including a zero row count', () => {
    const id = service.addQueryToHistory(entry)
    expect(service.getQueryHistory()).toEqual([
      { ...entry, id, errorMessage: undefined, createdAt: expect.any(String) }
    ])
  })

  it('filters by connection, success and search term', () => {
    service.addQueryToHistory(entry)
    service.addQueryToHistory({ ...entry, connectionId: 'c2', query: 'SELECT 2' })
    service.addQueryToHistory({ ...entry, success: false, errorMessage: 'bad', query: 'SELEC' })

    const queries = (filter: Parameters<typeof service.getQueryHistory>[0]) =>
      service.getQueryHistory(filter).map((row) => row.query)
    expect(queries({ connectionId: 'c2' })).toEqual(['SELECT 2'])
    expect(queries({ success: false })).toEqual(['SELEC'])
    expect(queries({ searchTerm: 'SELECT 1' })).toEqual(['SELECT 1'])
  })

  it('clears one connection or everything', () => {
    service.addQueryToHistory(entry)
    service.addQueryToHistory({ ...entry, connectionId: 'c2' })
    expect(service.clearHistory('c1')).toBe(1)
    expect(service.clearHistory()).toBe(1)
  })

  it('computes statistics per connection', () => {
    service.addQueryToHistory(entry)
    service.addQueryToHistory({ ...entry, success: false, executionTime: 20 })
    service.addQueryToHistory({ ...entry, connectionId: 'c2', executionTime: 500 })
    expect(service.getStatistics('c1')).toEqual({
      totalQueries: 2,
      successfulQueries: 1,
      failedQueries: 1,
      averageExecutionTime: 15
    })
  })

  it('saves, filters, updates and deletes queries', () => {
    const id = service.saveQuery({ name: 'Report', query: 'SELECT 1', tags: ['daily', 'sales'] })
    expect(service.getSavedQueries({ tags: ['sales'] })).toHaveLength(1)
    expect(service.getSavedQueries({ tags: ['sale'] })).toHaveLength(0)

    expect(service.updateSavedQuery(id, { name: 'Daily report' })).toBe(true)
    expect(service.updateSavedQuery(id, {})).toBe(false)
    expect(service.getSavedQueries()[0]).toMatchObject({
      name: 'Daily report',
      tags: ['daily', 'sales']
    })
    expect(service.deleteSavedQuery(id)).toBe(true)
  })
})
