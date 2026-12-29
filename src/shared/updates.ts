export interface Update {
  version: string
  notesUrl: string
  /** The installer for this computer. Null when the release page has to offer the choice. */
  installerUrl: string | null
}
