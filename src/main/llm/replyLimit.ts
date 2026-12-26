/** Long, because some models think for a while without sending anything. */
export const REPLY_LIMIT_MS = 90_000

/**
 * Waits for a model that may never reply. The limit counts from the last thing the model
 * sent, so `wait` can be called for each part of a slow answer.
 */
export class ReplyLimit {
  private readonly controller = new AbortController()
  /** Aborts the request when the person stops the answer or the limit passes. */
  readonly signal: AbortSignal

  constructor(signal: AbortSignal) {
    this.signal = AbortSignal.any([signal, this.controller.signal])
  }

  async wait<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // Reject first, or the aborted request would hide the reason
        reject(new Error(`The model sent nothing for ${REPLY_LIMIT_MS / 1000} seconds`))
        this.controller.abort()
      }, REPLY_LIMIT_MS)
    })
    try {
      return await Promise.race([work, limit])
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Yields the parts of a streamed reply and fails when the next one takes too long. */
export async function* streamWithLimit<T>(
  start: (signal: AbortSignal) => Promise<AsyncIterable<T>>,
  signal: AbortSignal
): AsyncGenerator<T> {
  const limit = new ReplyLimit(signal)
  const parts = (await limit.wait(start(limit.signal)))[Symbol.asyncIterator]()
  for (;;) {
    const { done, value } = await limit.wait(parts.next())
    if (done) return
    yield value
  }
}
