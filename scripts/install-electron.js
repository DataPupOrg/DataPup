// Installs Electron after every npm install.
//
// On a Mac, the Dock and app switcher take their name and icon from the app
// bundle. Without a packaged build that bundle is Electron's own, so this gives
// the local copy DataPup's name and icon.
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const NAME = 'DataPup'
const ELECTRON = path.join(__dirname, '../node_modules/electron')
const DIST = path.join(ELECTRON, 'dist')
const ORIGINAL = path.join(DIST, 'Electron.app')
const APP = path.join(DIST, `${NAME}.app`)
const APP_ICON = path.join(APP, 'Contents/Resources/electron.icns')
const ICON = path.join(__dirname, '../build/icons/icon.icns')

// The electron package reads this file to find the program it should start.
const PATH_FILE = path.join(ELECTRON, 'path.txt')
const EXECUTABLE = `${NAME}.app/Contents/MacOS/Electron`

function isBranded() {
  try {
    return (
      fs.readFileSync(PATH_FILE, 'utf8') === EXECUTABLE &&
      fs.readFileSync(APP_ICON).equals(fs.readFileSync(ICON))
    )
  } catch {
    return false
  }
}

function brand() {
  fs.rmSync(APP, { recursive: true, force: true })
  // A copy, so that a failure below leaves a working Electron.app behind.
  fs.cpSync(ORIGINAL, APP, { recursive: true, verbatimSymlinks: true })

  const plist = path.join(APP, 'Contents/Info.plist')
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    execFileSync('plutil', ['-replace', key, '-string', NAME, plist])
  }
  fs.copyFileSync(ICON, APP_ICON)

  // The changes break the bundle's signature, and the keychain needs a valid one.
  execFileSync('codesign', ['--force', '--sign', '-', APP], { stdio: 'pipe' })

  fs.writeFileSync(PATH_FILE, EXECUTABLE)
  fs.rmSync(ORIGINAL, { recursive: true })
}

const isMac = process.platform === 'darwin'

if (!isMac || !isBranded()) {
  execFileSync(process.execPath, [path.join(ELECTRON, 'install.js')], { stdio: 'inherit' })

  if (isMac) {
    try {
      brand()
    } catch (error) {
      // The app still runs, only under Electron's name.
      console.warn(`Could not rename the development app: ${error.message}`)
    }
  }
}
