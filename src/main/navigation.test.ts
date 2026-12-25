import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserWindow, shell } from 'electron'
import { isSafeExternalUrl, restrictNavigation } from './navigation'

vi.mock('electron', () => ({ shell: { openExternal: vi.fn() }, session: {} }))

const APP_URL = 'file:///app/index.html'

type Navigate = (event: { preventDefault: () => void }, url: string) => void
let navigate: Navigate
let openWindow: (details: { url: string }) => { action: string }

beforeEach(() => {
  vi.mocked(shell.openExternal).mockReset()
  restrictNavigation({
    webContents: {
      getURL: () => APP_URL,
      setWindowOpenHandler: (handler: typeof openWindow) => (openWindow = handler),
      on: (_event: string, handler: Navigate) => (navigate = handler)
    }
  } as unknown as BrowserWindow)
})

it.each(['file:///etc/passwd', 'smb://host/share', 'javascript:alert(1)', 'not a url'])(
  'does not hand %s to the operating system',
  (url) => {
    expect(isSafeExternalUrl(url)).toBe(false)
    expect(openWindow({ url })).toEqual({ action: 'deny' })
    expect(shell.openExternal).not.toHaveBeenCalled()
  }
)

describe('will-navigate', () => {
  it('opens web links in the browser and keeps the app on its own page', () => {
    const preventDefault = vi.fn()
    navigate({ preventDefault }, 'https://example.com/')
    expect(preventDefault).toHaveBeenCalled()
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/')
  })

  it('allows a reload', () => {
    const preventDefault = vi.fn()
    navigate({ preventDefault }, APP_URL)
    expect(preventDefault).not.toHaveBeenCalled()
  })
})
