import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseConnection, SecureStorage } from './secureStorage'

const paths = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => paths.userData, getName: () => 'DataPup', getVersion: () => '1.0.0' }
}))

const connection: DatabaseConnection = {
  id: 'c1',
  name: 'Local',
  type: 'postgresql',
  host: 'localhost',
  port: 5432,
  database: 'shop',
  username: 'admin',
  password: 'top-secret',
  readonly: true,
  createdAt: '2025-01-01T00:00:00.000Z'
}

let storage: SecureStorage

beforeEach(() => {
  paths.userData = mkdtempSync(join(tmpdir(), 'datapup-'))
  storage = new SecureStorage()
})

afterEach(() => rmSync(paths.userData, { recursive: true }))

describe('connections', () => {
  it('round trips a connection without writing the password in plain text', () => {
    storage.saveConnection(connection)
    expect(storage.getConnection('c1')).toEqual(connection)
    expect(readFileSync(join(paths.userData, 'connections.json'), 'utf8')).not.toContain(
      'top-secret'
    )
  })

  it('replaces a connection with the same id', () => {
    storage.saveConnection(connection)
    storage.saveConnection({ ...connection, name: 'Renamed' })
    expect(storage.listConnections().map((c) => c.name)).toEqual(['Renamed'])
  })

  it('keeps the password when an update leaves it out', () => {
    storage.saveConnection(connection)
    expect(storage.updateConnection('c1', { host: 'db.internal', readonly: false })).toBe(true)
    expect(storage.getConnection('c1')).toMatchObject({
      host: 'db.internal',
      readonly: false,
      password: 'top-secret'
    })
  })

  it('reports whether there was something to change', () => {
    storage.saveConnection(connection)
    expect(storage.updateConnection('missing', { name: 'x' })).toBe(false)
    expect(storage.deleteConnection('missing')).toBe(false)
    expect(storage.deleteConnection('c1')).toBe(true)
    expect(storage.listConnections()).toEqual([])
  })
})

describe('key-value storage', () => {
  it('sets, reads and deletes encrypted values', () => {
    storage.set('ai-api-key-openai', 'sk-123')
    expect(storage.get('ai-api-key-openai')).toBe('sk-123')
    expect(readFileSync(join(paths.userData, 'generic-storage.json'), 'utf8')).not.toContain(
      'sk-123'
    )

    storage.delete('ai-api-key-openai')
    expect(storage.get('ai-api-key-openai')).toBeNull()
  })
})
