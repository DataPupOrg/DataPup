import { describe, expect, it, vi } from 'vitest'
import { QueryQueue } from './queryQueue'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

const flush = () => new Promise((resolve) => setTimeout(resolve))

describe('QueryQueue', () => {
  it('runs one query at a time and carries on after a failure', async () => {
    const queue = new QueryQueue(vi.fn())
    const first = deferred()
    const second = vi.fn(async () => 'second')

    const failing = queue.run(() => first.promise.then(() => Promise.reject(new Error('no'))))
    const next = queue.run(second)
    await flush()
    expect(second).not.toHaveBeenCalled()

    first.resolve()
    await expect(failing).rejects.toThrow('no')
    await expect(next).resolves.toBe('second')
  })

  it('drops a waiting query without touching the running one', async () => {
    const interrupt = vi.fn()
    const queue = new QueryQueue(interrupt)
    const first = deferred()
    const waiting = vi.fn()

    const running = queue.run(() => first.promise, 'a')
    const dropped = queue.run(waiting, 'b')
    await flush()
    expect(await queue.cancel('b')).toBe(true)

    first.resolve()
    await running
    await expect(dropped).rejects.toThrow('Query cancelled')
    expect(waiting).not.toHaveBeenCalled()
    expect(interrupt).not.toHaveBeenCalled()
  })

  it('holds the next query until the cancel request is through', async () => {
    const request = deferred()
    const queue = new QueryQueue(() => request.promise)
    const first = deferred()
    const next = vi.fn(async () => {})

    queue.run(() => first.promise, 'a')
    const nextRun = queue.run(next, 'b')
    await flush()
    const cancelled = queue.cancel('a')
    first.resolve()
    await flush()
    expect(next).not.toHaveBeenCalled()

    request.resolve()
    expect(await cancelled).toBe(true)
    await nextRun
    expect(next).toHaveBeenCalled()
  })

  it('ignores a query that has finished', async () => {
    const interrupt = vi.fn()
    const queue = new QueryQueue(interrupt)
    await queue.run(async () => {}, 'a')
    expect(await queue.cancel('a')).toBe(false)
    expect(interrupt).not.toHaveBeenCalled()
  })
})
