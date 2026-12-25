import { useSyncExternalStore } from 'react'

const QUIET_KEY = 'datapup-quiet-mode'

const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const readQuiet = () => localStorage.getItem(QUIET_KEY) === 'true'

const setQuiet = (quiet: boolean) => {
  localStorage.setItem(QUIET_KEY, String(quiet))
  listeners.forEach((listener) => listener())
}

/** Quiet mode hides Biscuit everywhere. */
export function useQuietMode() {
  return { isQuiet: useSyncExternalStore(subscribe, readQuiet), setQuiet }
}
