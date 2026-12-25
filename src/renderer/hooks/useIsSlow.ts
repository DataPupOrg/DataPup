import { useEffect, useState } from 'react'

const SLOW_AFTER_MS = 3000

/** Turns true once something has been running for long enough to say so. */
export function useIsSlow(startedAt: number | undefined): boolean {
  const [slowStart, setSlowStart] = useState<number>()

  useEffect(() => {
    if (startedAt === undefined) return
    const timer = setTimeout(() => setSlowStart(startedAt), startedAt + SLOW_AFTER_MS - Date.now())
    return () => clearTimeout(timer)
  }, [startedAt])

  return startedAt !== undefined && slowStart === startedAt
}
