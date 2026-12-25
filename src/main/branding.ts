import { app, Menu } from 'electron'

/**
 * Must run after the app is ready. Electron has by then used the package name,
 * "data-pup", to pick the folder for saved connections and the keychain entry
 * for their passwords. Renaming the app earlier would lose both.
 */
export function applyAppName(): void {
  app.setName('DataPup')

  // Electron builds its default menu with the old name, as in "Quit data-pup".
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'fileMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' }
      ])
    )
  }
}
