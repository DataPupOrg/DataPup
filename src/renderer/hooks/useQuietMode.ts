import { useState } from 'react'

const QUIET_KEY = 'datapup-quiet-mode'

/** Quiet mode hides Biscuit. */
export function useQuietMode() {
  const [isQuiet, setIsQuiet] = useState(() => localStorage.getItem(QUIET_KEY) === 'true')

  const setQuiet = (quiet: boolean) => {
    setIsQuiet(quiet)
    localStorage.setItem(QUIET_KEY, String(quiet))
  }

  return { isQuiet, setQuiet }
}
