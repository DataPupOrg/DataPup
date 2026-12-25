import { BrowserWindow, session, shell } from 'electron'

const EXTERNAL_PROTOCOLS = ['https:', 'http:', 'mailto:']

export function isSafeExternalUrl(url: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.includes(new URL(url).protocol)
  } catch {
    return false
  }
}

function openExternally(url: string): void {
  if (isSafeExternalUrl(url)) {
    void shell.openExternal(url)
  }
}

// The preload API can read saved passwords, so the window must never load another page.
export function restrictNavigation(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url)
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    if (url === window.webContents.getURL()) return
    event.preventDefault()
    openExternally(url)
  })
}

export function restrictPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write')
  })
}
