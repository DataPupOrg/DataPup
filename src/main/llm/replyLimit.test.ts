import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { REPLY_LIMIT_MS, streamWithLimit } from './replyLimit'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function* reply(delays: number[]) {
  for (const delay of delays) {
    await new Promise((resolve) => setTimeout(resolve, delay))
    yield delay
  }
}

const collect = async (parts: AsyncIterable<number>) => {
  const received: number[] = []
  for await (const part of parts) received.push(part)
  return received
}

it('keeps a slow answer that is still arriving', async () => {
  const delays = Array(5).fill(REPLY_LIMIT_MS - 1)
  const received = collect(streamWithLimit(async () => reply(delays), new AbortController().signal))
  await vi.runAllTimersAsync()
  expect(await received).toEqual(delays)
})

it.each([
  ['never answers', () => new Promise<never>(() => {})],
  ['goes silent halfway', async () => reply([1, REPLY_LIMIT_MS + 1])]
])('gives up on a model that %s and aborts the request', async (_, start) => {
  let request: AbortSignal | undefined
  const received = collect(
    streamWithLimit<number>((signal) => {
      request = signal
      return start()
    }, new AbortController().signal)
  )
  const failure = expect(received).rejects.toThrow('The model sent nothing for 90 seconds')
  await vi.runAllTimersAsync()
  await failure
  expect(request?.aborted).toBe(true)
})
