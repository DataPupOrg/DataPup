import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Update } from '../../shared/updates'

const AUTOMATIC_KEY = 'datapup-check-updates'
const DISMISSED_KEY = 'datapup-dismissed-update'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** The outcome of a check the user asked for. Automatic checks stay silent. */
export type ManualCheck = 'checking' | 'latest' | 'failed'

interface UpdateContextValue {
  /** The running version. Empty until it has been read. */
  version: string
  /** The version to tell the user about, if any. */
  update: Update | null
  isDownloading: boolean
  isAutomatic: boolean
  manualCheck: ManualCheck | null
  setAutomatic: (automatic: boolean) => void
  checkNow: () => void
  dismiss: () => void
  startDownload: () => void
}

const UpdateContext = createContext<UpdateContextValue | null>(null)

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState('')
  const [found, setFound] = useState<Update | null>(null)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY))
  const [isAutomatic, setIsAutomatic] = useState(
    () => localStorage.getItem(AUTOMATIC_KEY) !== 'false'
  )
  const [downloading, setDownloading] = useState<string | null>(null)
  const [manualCheck, setManualCheck] = useState<ManualCheck | null>(null)
  const lastCheck = useRef(0)

  const check = async () => {
    const { success, update } = await window.api.updates.find()
    if (success) {
      lastCheck.current = Date.now()
      setFound(update)
    }
    if (update) setManualCheck(null)
    return { success, update }
  }

  useEffect(() => {
    void window.api.updates.getVersion().then(setVersion)
  }, [])

  // Looking every hour also retries after a failure and catches up after the computer slept.
  useEffect(() => {
    if (!isAutomatic) return
    const checkWhenDue = () => {
      if (Date.now() - lastCheck.current >= DAY) void check()
    }
    checkWhenDue()
    const timer = setInterval(checkWhenDue, HOUR)
    return () => clearInterval(timer)
  }, [isAutomatic])

  const saveDismissed = (dismissedVersion: string) => {
    localStorage.setItem(DISMISSED_KEY, dismissedVersion)
    setDismissed(dismissedVersion)
  }

  const setAutomatic = (automatic: boolean) => {
    localStorage.setItem(AUTOMATIC_KEY, String(automatic))
    setIsAutomatic(automatic)
  }

  const checkNow = async () => {
    setManualCheck('checking')
    const { success, update } = await check()
    if (update) {
      saveDismissed('')
      setDownloading(null)
    } else {
      setManualCheck(success ? 'latest' : 'failed')
    }
  }

  return (
    <UpdateContext.Provider
      value={{
        version,
        update: found && found.version !== dismissed ? found : null,
        isDownloading: found !== null && found.version === downloading,
        isAutomatic,
        manualCheck,
        setAutomatic,
        checkNow,
        dismiss: () => found && saveDismissed(found.version),
        startDownload: () => found && setDownloading(found.version)
      }}
    >
      {children}
    </UpdateContext.Provider>
  )
}

export function useUpdates(): UpdateContextValue {
  const context = useContext(UpdateContext)
  if (!context) throw new Error('useUpdates must be used inside UpdateProvider')
  return context
}
