import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseManager } from './manager'

const { driver } = vi.hoisted(() => ({
  driver: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    query: vi.fn(),
    updateRow: vi.fn(),
    getConnectionInfo: vi.fn()
  }
}))

vi.mock('./factory', () => ({
  DatabaseManagerFactory: class {
    getManager(type: string) {
      return type === 'fake' ? driver : null
    }
    getSupportedTypes() {
      return ['fake']
    }
  }
}))

const config = { type: 'fake', host: 'h', port: 1, database: 'd', username: 'u', password: 'p' }

let manager: DatabaseManager

beforeEach(async () => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  driver.connect.mockResolvedValue({ success: true, message: 'ok' })
  driver.disconnect.mockResolvedValue({ success: true, message: 'ok' })
  manager = new DatabaseManager()
  await manager.connect(config, 'c1')
})

describe('connect', () => {
  it('rejects unsupported types', async () => {
    const result = await manager.connect({ ...config, type: 'nope' }, 'c2')
    expect(result).toMatchObject({ success: false, message: 'Unsupported database type: nope' })
  })

  it('closes the previous connection first', async () => {
    await manager.connect(config, 'c2')
    expect(driver.disconnect).toHaveBeenCalledWith('c1')
  })
})

describe('testConnection', () => {
  it('closes the temporary connection', async () => {
    expect((await manager.testConnection(config)).success).toBe(true)
    expect(driver.disconnect).toHaveBeenCalledWith(driver.connect.mock.lastCall?.[1])
  })
})

describe('operations', () => {
  it('forwards to the active driver', async () => {
    driver.query.mockResolvedValue({ success: true, message: 'ok', data: [1] })
    expect((await manager.query('c1', 'SELECT 1', 's1')).data).toEqual([1])
    expect(driver.query).toHaveBeenCalledWith('c1', 'SELECT 1', 's1')
  })

  it('fails for a connection that is not active', async () => {
    expect((await manager.query('other', 'SELECT 1')).error).toBe('No active connection')
    expect(driver.query).not.toHaveBeenCalled()
  })

  it('turns a thrown error into a failed result', async () => {
    driver.updateRow.mockRejectedValue(new Error('boom'))
    expect(await manager.updateRow('c1', 't', { id: 1 }, {})).toEqual({
      success: false,
      message: 'Update operation failed',
      error: 'boom',
      affectedRows: 0
    })
  })

  it('has no active connection after disconnect', async () => {
    await manager.disconnect('c1')
    expect((await manager.query('c1', 'SELECT 1')).success).toBe(false)
  })
})
