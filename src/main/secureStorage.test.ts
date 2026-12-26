import { createCipheriv, createHash } from 'crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseConnection, SecureStorage } from './secureStorage'

const paths = vi.hoisted(() => ({ userData: '' }))
const keychain = vi.hoisted(() => ({ available: false }))

vi.mock('electron', () => ({
  app: { getPath: () => paths.userData, getName: () => 'DataPup' }
}))

vi.mock('./keychain', () => ({
  keychain: {
    isEncryptionAvailable: async () => keychain.available,
    encryptString: async (text: string) => Buffer.from(text).reverse(),
    decryptString: async (encrypted: Buffer) => {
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
  it('round trips a connection without writing the password in plain text', async () => {
    await storage.saveConnection(connection)
    expect(await storage.getConnection('c1')).toEqual(connection)
    expect(readFileSync(join(paths.userData, 'connections.json'), 'utf8')).not.toContain(
      'top-secret'
    )
  })

  it('replaces a connection with the same id', async () => {
    await storage.saveConnection(connection)
    await storage.saveConnection({ ...connection, name: 'Renamed' })
    expect(storage.listConnections().map((c) => c.name)).toEqual(['Renamed'])
  })

  it('keeps the password when an update leaves it out', async () => {
    await storage.saveConnection(connection)
    expect(await storage.updateConnection('c1', { host: 'db.internal', readonly: false })).toBe(
      true
    )
    expect(await storage.getConnection('c1')).toMatchObject({
      host: 'db.internal',
      readonly: false,
      password: 'top-secret'
    })
  })

  it('reports whether there was something to change', async () => {
    await storage.saveConnection(connection)
    expect(await storage.updateConnection('missing', { name: 'x' })).toBe(false)
    expect(storage.deleteConnection('missing')).toBe(false)
    expect(storage.deleteConnection('c1')).toBe(true)
    expect(storage.listConnections()).toEqual([])
  })
})

describe('key-value storage', () => {
  it('sets, reads and deletes encrypted values', async () => {
    await storage.set('ai-api-key-openai', 'sk-123')
    expect(await storage.get('ai-api-key-openai')).toBe('sk-123')
    expect(readFileSync(join(paths.userData, 'generic-storage.json'), 'utf8')).not.toContain(
      'sk-123'
    )

    storage.delete('ai-api-key-openai')
    expect(await storage.get('ai-api-key-openai')).toBeNull()
  })

  it('keeps other values when one cannot be read', async () => {
    keychain.available = true
    await storage.set('ai-api-key-openai', 'sk-123')
    keychain.available = false
    expect(await storage.get('ai-api-key-openai')).toBeNull()

    await storage.set('ai-api-key-claude', 'sk-456')
    keychain.available = true
    expect(await storage.get('ai-api-key-openai')).toBe('sk-123')
    expect(await storage.get('ai-api-key-claude')).toBe('sk-456')
  })
})

describe('migrateStoredSecrets', () => {
  beforeEach(() => {
    const { password, ...rest } = connection
    writeStored('connections.json', [{ ...rest, encryptedPassword: encryptAsReleased(password) }])
    writeStored('generic-storage.json', { 'ai-api-key-openai': encryptAsReleased('sk-123') })
  })

  it('moves secrets saved by the released app into the keychain', async () => {
    keychain.available = true
    await storage.migrateStoredSecrets()

    expect(readStored('connections.json')[0].encryptedPassword).toMatch(/^safe:/)
    expect(readStored('generic-storage.json')['ai-api-key-openai']).toMatch(/^safe:/)
    expect(await storage.getConnection('c1')).toEqual(connection)
    expect(await storage.get('ai-api-key-openai')).toBe('sk-123')
  })

  it('moves them to a private local key when there is no keychain', async () => {
    await storage.migrateStoredSecrets()

    expect(readStored('connections.json')[0].encryptedPassword).toMatch(/^local:/)
    expect(await storage.getConnection('c1')).toEqual(connection)
    expect(statSync(join(paths.userData, 'local.key')).mode & 0o077).toBe(0)
  })

  it('moves locally encrypted secrets into a keychain that appears later', async () => {
    await storage.migrateStoredSecrets()
    keychain.available = true
    await storage.migrateStoredSecrets()

    expect(readStored('connections.json')[0].encryptedPassword).toMatch(/^safe:/)
    expect(await storage.getConnection('c1')).toEqual(connection)
  })

  it('says what to do when a saved password cannot be read', async () => {
    keychain.available = true
    await storage.migrateStoredSecrets()
    keychain.available = false
    await expect(storage.getConnection('c1')).rejects.toThrow('enter it again')
    expect(storage.listConnections()).toHaveLength(1)
  })

  it('keeps a connection that is deleted while it runs deleted', async () => {
    const migration = storage.migrateStoredSecrets()
    storage.deleteConnection('c1')
    await migration

    expect(storage.listConnections()).toEqual([])
    expect(await storage.get('ai-api-key-openai')).toBe('sk-123')
  })
})
