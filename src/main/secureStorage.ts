import { app, safeStorage } from 'electron'
import { join } from 'path'
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs'
import { createHash, randomBytes } from 'crypto'
import { createPasswordCipher } from './passwordCipher'

// The legacy key used to include the app version. Every release so far reported
// 1.0.0, so the value is pinned to keep saved secrets readable after an upgrade.
const LEGACY_KEY_VERSION = '1.0.0'

interface DatabaseConnection {
  id: string
  name: string
  type: string
  host: string
  port: number
  database: string
  username: string
  password: string
  secure?: boolean
  allowSelfSigned?: boolean
  readonly?: boolean
  createdAt: string
  lastUsed?: string
}

interface EncryptedConnection {
  id: string
  name: string
  type: string
  host: string
  port: number
  database: string
  username: string
  encryptedPassword: string
  secure?: boolean
  allowSelfSigned?: boolean
  readonly?: boolean
  createdAt: string
  lastUsed?: string
}

const PRIVATE_FILE = { encoding: 'utf8', mode: 0o600 } as const

class SecureStorage {
  private storagePath: string
  private cipher: ReturnType<typeof createPasswordCipher>

  constructor() {
    // Use app-specific user data directory
    this.storagePath = join(app.getPath('userData'), 'connections.json')

    this.cipher = createPasswordCipher(this.generateEncryptionKey(), safeStorage, () =>
      this.getLocalKey()
    )

    // Ensure the directory exists
    const dir = join(app.getPath('userData'))
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
  }

  private generateEncryptionKey(): string {
    // Use a combination of machine-specific identifiers
    const machineId = app.getPath('userData')
    const appName = app.getName()

    return createHash('sha256')
      .update(`${machineId}-${appName}-${LEGACY_KEY_VERSION}`)
      .digest('hex')
  }

  private getLocalKey(): Buffer {
    const path = join(app.getPath('userData'), 'local.key')
    if (!existsSync(path)) {
      writeFileSync(path, randomBytes(32).toString('hex'), PRIVATE_FILE)
    }
    return Buffer.from(readFileSync(path, 'utf8'), 'hex')
  }

  hasKeychain(): boolean {
    return safeStorage.isEncryptionAvailable()
  }

  private encrypt(text: string): string {
    return this.cipher.encrypt(text)
  }

  private decrypt(encryptedText: string): string {
    return this.cipher.decrypt(encryptedText)
  }

  /**
   * Re-encrypt values written by older releases, and values written before a
   * keychain was available, with the best key available now. Must run after
   * the app is ready. Values that cannot be decrypted are left untouched.
   */
  migrateStoredSecrets(): void {
    const reencrypt = (value: string): string => {
      if (!this.cipher.isOutdated(value)) return value
      try {
        return this.cipher.encrypt(this.cipher.decrypt(value))
      } catch {
        return value
      }
    }

    try {
      const connections = this.loadConnections()
      const migrated = connections.map((conn) => ({
        ...conn,
        encryptedPassword: reencrypt(conn.encryptedPassword)
      }))
      if (migrated.some((conn, i) => conn.encryptedPassword !== connections[i].encryptedPassword)) {
        this.saveConnections(migrated)
      }

      const stored = this.loadGenericStorage()
      const entries = Object.entries(stored).map(([key, value]) => [key, reencrypt(value)])
      if (entries.some(([key, value]) => value !== stored[key])) {
        this.saveGenericStorage(Object.fromEntries(entries))
      }
    } catch (error) {
      console.error('Error migrating stored secrets:', error)
    }
  }

  private loadConnections(): EncryptedConnection[] {
    try {
      if (!existsSync(this.storagePath)) {
        return []
      }
      const data = readFileSync(this.storagePath, 'utf8')
      return JSON.parse(data)
    } catch (error) {
      console.error('Error loading connections:', error)
      return []
    }
  }

  private saveConnections(connections: EncryptedConnection[]): void {
    try {
      writeFileSync(this.storagePath, JSON.stringify(connections, null, 2), PRIVATE_FILE)
    } catch (error) {
      console.error('Error saving connections:', error)
      throw error
    }
  }

  saveConnection(connection: DatabaseConnection): void {
    const connections = this.loadConnections()

    const encryptedConnection: EncryptedConnection = {
      id: connection.id,
      name: connection.name,
      type: connection.type,
      host: connection.host,
      port: connection.port,
      database: connection.database,
      username: connection.username,
      encryptedPassword: this.encrypt(connection.password),
      secure: connection.secure,
      allowSelfSigned: connection.allowSelfSigned,
      readonly: connection.readonly,
      createdAt: connection.createdAt,
      lastUsed: connection.lastUsed
    }

    // Check if connection with same ID already exists
    const existingIndex = connections.findIndex((c) => c.id === connection.id)
    if (existingIndex >= 0) {
      connections[existingIndex] = encryptedConnection
    } else {
      connections.push(encryptedConnection)
    }

    this.saveConnections(connections)
  }

  listConnections(): Omit<DatabaseConnection, 'password'>[] {
    return this.loadConnections().map(({ encryptedPassword: _encryptedPassword, ...conn }) => conn)
  }

  getConnection(id: string): DatabaseConnection | null {
    const conn = this.loadConnections().find((conn) => conn.id === id)
    if (!conn) return null

    const { encryptedPassword, ...rest } = conn
    try {
      return { ...rest, password: this.decrypt(encryptedPassword) }
    } catch {
      throw new Error(
        'The saved password can no longer be read. Edit the connection and enter it again.'
      )
    }
  }

  deleteConnection(id: string): boolean {
    const connections = this.loadConnections()
    const initialLength = connections.length
    const filteredConnections = connections.filter((conn) => conn.id !== id)

    if (filteredConnections.length < initialLength) {
      this.saveConnections(filteredConnections)
      return true
    }
    return false
  }

  updateLastUsed(id: string): void {
    const connections = this.loadConnections()
    const connection = connections.find((conn) => conn.id === id)

    if (connection) {
      connection.lastUsed = new Date().toISOString()
      this.saveConnections(connections)
    }
  }

  updateConnection(id: string, updates: Partial<DatabaseConnection>): boolean {
    const connections = this.loadConnections()
    const connectionIndex = connections.findIndex((conn) => conn.id === id)

    if (connectionIndex === -1) {
      return false
    }

    const existingConnection = connections[connectionIndex]

    // Update the connection with new values
    const updatedConnection: EncryptedConnection = {
      ...existingConnection,
      name: updates.name ?? existingConnection.name,
      type: updates.type ?? existingConnection.type,
      host: updates.host ?? existingConnection.host,
      port: updates.port ?? existingConnection.port,
      database: updates.database ?? existingConnection.database,
      username: updates.username ?? existingConnection.username,
      secure: updates.secure ?? existingConnection.secure,
      allowSelfSigned: updates.allowSelfSigned ?? existingConnection.allowSelfSigned,
      readonly: updates.readonly ?? existingConnection.readonly
    }

    // Only update password if provided
    if (updates.password) {
      updatedConnection.encryptedPassword = this.encrypt(updates.password)
    }

    connections[connectionIndex] = updatedConnection
    this.saveConnections(connections)
    return true
  }

  // Generic key-value storage methods
  private getGenericStoragePath(): string {
    return join(app.getPath('userData'), 'generic-storage.json')
  }

  private loadGenericStorage(): Record<string, string> {
    try {
      const path = this.getGenericStoragePath()
      return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
    } catch (error) {
      console.error('Error loading generic storage:', error)
      return {}
    }
  }

  private saveGenericStorage(encryptedData: Record<string, string>): void {
    try {
      writeFileSync(
        this.getGenericStoragePath(),
        JSON.stringify(encryptedData, null, 2),
        PRIVATE_FILE
      )
    } catch (error) {
      console.error('Error saving generic storage:', error)
      throw error
    }
  }

  has(key: string): boolean {
    return this.get(key) !== null
  }

  get(key: string): string | null {
    const value = this.loadGenericStorage()[key]
    if (!value) return null
    try {
      return this.decrypt(value) || null
    } catch (error) {
      console.error(`Error decrypting ${key}:`, error)
      return null
    }
  }

  set(key: string, value: string): void {
    this.saveGenericStorage({ ...this.loadGenericStorage(), [key]: this.encrypt(value) })
  }

  delete(key: string): void {
    const storage = this.loadGenericStorage()
    delete storage[key]
    this.saveGenericStorage(storage)
  }
}

export { SecureStorage }
export type { DatabaseConnection, EncryptedConnection }
