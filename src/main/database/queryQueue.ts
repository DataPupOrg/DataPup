/** Runs queries one at a time and can cancel one of them by id. */
export class QueryQueue {
  private tail: Promise<unknown> = Promise.resolve()
  private interrupting: Promise<unknown> = Promise.resolve()
  private readonly waiting = new Set<string>()
  private running?: string

  /** @param interrupt Asks the server to stop whatever the connection is running. */
  constructor(private readonly interrupt: () => Promise<void>) {}

  run<T>(task: () => Promise<T>, queryId?: string): Promise<T> {
    if (queryId) this.waiting.add(queryId)

    const result = this.tail.then(async () => {
      if (queryId && !this.waiting.delete(queryId)) throw new Error('Query cancelled')
      this.running = queryId
      try {
        return await task()
      } finally {
        this.running = undefined
        // A late cancel request would otherwise stop the next query
        await this.interrupting
      }
    })
    this.tail = result.catch(() => {})
    return result
  }

  /** Returns false when the query has already finished. */
  async cancel(queryId: string): Promise<boolean> {
    if (this.waiting.delete(queryId)) return true
    if (this.running !== queryId) return false

    const request = this.interrupt()
    this.interrupting = request.catch(() => {})
    await request
    return true
  }
}
