import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from 'electron'
import { findUpdate, isNewer } from './updates'

vi.mock('electron', () => ({
  app: { getVersion: () => '0.1.1', runningUnderARM64Translation: false }
}))

const PAGE = 'https://github.com/DataPupOrg/DataPup/releases/tag/v0.1.2'
const FILES = [
  'linux-amd64.deb',
  'linux-x86_64.AppImage',
  'mac-arm64.dmg',
  'mac-x64.dmg',
  'win-x64.exe'
]

const fetchMock = vi.fn()

function publish(version: string, files = FILES) {
  const assets = files.map((file) => {
    const name = `DataPup-${version}-${file}`
    return { name, browser_download_url: `https://github.com/${name}` }
  })
  fetchMock.mockResolvedValue(
    Response.json({ tag_name: `v${version}`, html_url: PAGE, assets, body: 'notes' })
  )
}

function runOn(platform: string, arch: string, isTranslated = false) {
  vi.stubGlobal('process', { ...process, platform, arch })
  Object.assign(app, { runningUnderARM64Translation: isTranslated })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['v0.1.2', '0.1.1', true],
  ['v0.1.10', '0.1.9', true],
  ['v1.0.0', '0.9.9', true],
  ['v0.1.1', '0.1.1', false],
  ['v0.1.9', '0.2.0', false],
  ['v0.9.9', '1.0.0', false]
])('compares %s with %s', (candidate, current, expected) => {
  expect(isNewer(candidate, current)).toBe(expected)
})

describe('findUpdate', () => {
  it.each([
    ['darwin', 'arm64', false, 'mac-arm64.dmg'],
    ['darwin', 'x64', false, 'mac-x64.dmg'],
    ['darwin', 'x64', true, 'mac-arm64.dmg'],
    ['win32', 'x64', false, 'win-x64.exe']
  ])('picks the installer for %s %s (translated: %s)', async (platform, arch, translated, file) => {
    runOn(platform, arch, translated)
    publish('0.1.2')
    expect(await findUpdate()).toEqual({
      version: '0.1.2',
      notesUrl: PAGE,
      installerUrl: `https://github.com/DataPup-0.1.2-${file}`
    })
  })

  it('leaves the choice of file to the release page on Linux', async () => {
    runOn('linux', 'x64')
    publish('0.1.2')
    expect(await findUpdate()).toMatchObject({ version: '0.1.2', installerUrl: null })
  })

  it('falls back to the release page when the installer is missing', async () => {
    runOn('win32', 'x64')
    publish('0.1.2', ['mac-arm64.dmg'])
    expect(await findUpdate()).toMatchObject({ installerUrl: null })
  })

  it('finds nothing when this is the latest version', async () => {
    publish('0.1.1')
    expect(await findUpdate()).toBeNull()
  })

  it('sends the app name and nothing about the user', async () => {
    publish('0.1.1')
    await findUpdate()
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.github.com/repos/DataPupOrg/DataPup/releases/latest')
    expect(options.headers).toEqual({
      accept: 'application/vnd.github+json',
      'user-agent': 'DataPup'
    })
    expect(options.body).toBeUndefined()
  })

  it('fails when GitHub refuses or answers with something else', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 403 }))
    await expect(findUpdate()).rejects.toThrow('403')
    fetchMock.mockResolvedValue(Response.json({ tag_name: 'nightly', assets: [] }))
    await expect(findUpdate()).rejects.toThrow('Not a version')
  })
})
