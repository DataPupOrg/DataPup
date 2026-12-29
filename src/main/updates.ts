import { app } from 'electron'
import type { Update } from '../shared/updates'

// GitHub leaves drafts and pre-releases out of this address.
const LATEST_RELEASE = 'https://api.github.com/repos/DataPupOrg/DataPup/releases/latest'
const TIMEOUT_MS = 10_000

interface Release {
  tag_name: string
  html_url: string
  assets: { name: string; browser_download_url: string }[]
}

function parseVersion(text: string): number[] {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(text)
  if (!match) throw new Error(`Not a version: ${text}`)
  return match.slice(1).map(Number)
}

export function isNewer(candidate: string, current: string): boolean {
  const installed = parseVersion(current)
  const difference = parseVersion(candidate)
    .map((part, index) => part - installed[index])
    .find((part) => part !== 0)
  return difference !== undefined && difference > 0
}

/** The end of the installer's file name, as set by artifactName in package.json. */
function installerSuffix(): string | null {
  if (process.platform === 'win32') return '-win-x64.exe'
  if (process.platform === 'darwin') {
    const isAppleSilicon = process.arch === 'arm64' || app.runningUnderARM64Translation
    return isAppleSilicon ? '-mac-arm64.dmg' : '-mac-x64.dmg'
  }
  // Linux has a .deb and an AppImage, and only the user knows which one they want.
  return null
}

/** Returns null when this is the latest version, and throws when GitHub cannot tell. */
export async function findUpdate(): Promise<Update | null> {
  const response = await fetch(LATEST_RELEASE, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'DataPup' },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`GitHub answered with status ${response.status}`)

  const release = (await response.json()) as Release
  if (!isNewer(release.tag_name, app.getVersion())) return null

  const suffix = installerSuffix()
  const installer = suffix && release.assets.find(({ name }) => name.endsWith(suffix))
  return {
    version: release.tag_name.replace(/^v/, ''),
    notesUrl: release.html_url,
    installerUrl: installer ? installer.browser_download_url : null
  }
}
