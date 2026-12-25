import { createCipheriv, createHash } from 'crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseConnection, SecureStorage } from './secureStorage'

const paths = vi.hoisted(() => ({ userData: '' }))
const keychain = vi.hoisted(() => ({ available: false }))

vi.mock('electron', () => ({
  app: { getPath: () => paths.userData, getName: () => 'DataPup' },
  safeStorage: {
    isEncryptionAvailable: () => keychain.available,
    encryptString: (text: string) => Buffer.from(text).reverse(),
    decryptString: (encrypted: Buffer) => {
      if (!keychain.available) throw new Error('keychain is locked')
      return Buffer.from(encrypted).reverse().toString()
    }
  }
}))

// Written by the released app, which built its key from the version 1.0.0.
function encryptAsReleased(text: string): string {
  const key = createHash('sha256').update(`${paths.userData}-DataPup-1.0.0`).digest('hex')
  const iv = Buffer.alloc(16, 7)
  const cipher = createCipheriv('aes-256-cbc', key.slice(0, 32), iv)
  return `${iv.toString('hex')}:${cipher.update(text, 'utf8', 'hex')}${cipher.final('hex')}`
}

const readStored = (file: string) => JSON.parse(readFileSync(join(paths.userData, file), 'utf8'))
const writeStored = (file: string, data: unknown) =>
  writeFileSync(join(paths.userData, file), JSON.stringify(data))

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
  keychain.available = false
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

  it('keeps other values when one cannot be read', () => {
    keychain.available = true
    storage.set('ai-api-key-openai', 'sk-123')
    keychain.available = false
    expect(storage.get('ai-api-key-openai')).toBeNull()

    storage.set('ai-api-key-claude', 'sk-456')
    keychain.available = true
    expect(storage.get('ai-api-key-openai')).toBe('sk-123')
    expect(storage.get('ai-api-key-claude')).toBe('sk-456')
  })
})

describe('migrateStoredSecrets', () => {
  beforeEach(() => {
    const { password, ...rest } = connection
    writeStored('connections.json', [{ ...rest, encryptedPassword: encryptAsReleased(password) }])
    writeStored('generic-storage.json', { 'ai-api-key-openai': encryptAsReleased('sk-123') })
  })

  it('moves secrets saved by the released app into the keychain', () => {
    keychain.available = true
    storage.migrateStoredSecrets()

    expect(readStored('connections.json')[0].encryptedPassword).toMatch(/^safe:/)
    expect(readStored('generic-storage.json')['ai-api-key-openai']).toMatch(/^safe:/)
    expect(storage.getConnection('c1')).toEqual(connection)
    expect(storage.get('ai-api-key-openai')).toBe('sk-123')
  })

  it('moves them to a private local key when there is no keychain', () => {
    storage.migrateStoredSecrets()

    expect(readStored('connections.json')[0].encryptedPassword).toMatch(/^local:/)
    expect(storage.getConnection('c1')).toEqual(connection)
    expect(statSync(join(paths.userData, 'local.key')).mode & 0o077).toBe(0)
  })

  it('moves locally encrypted secrets into a keychain that appears later', () => {
    storage.migrateStoredSecrets()
    keychain.available = true
    storage.migrateStoredSecrets()

    expect(readStored('connections.json')[0].encryptedPassword).toMatch(/^safe:/)
    expect(storage.getConnection('c1')).toEqual(connection)
  })

  it('says what to do when a saved password cannot be read', () => {
    keychain.available = true
    storage.migrateStoredSecrets()
    keychain.available = false
    expect(() => storage.getConnection('c1')).toThrow('enter it again')
    expect(storage.listConnections()).toHaveLength(1)
  })
})
