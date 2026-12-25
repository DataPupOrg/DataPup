import { describe, expect, it } from 'vitest'
import packageJson from '../../package.json'

describe('app name', () => {
  // Electron names the folder for saved connections and the keychain entry
  // after these fields, so a change here would lose what users have saved.
  it('keeps the package name that saved data is stored under', () => {
    expect(packageJson.name).toBe('data-pup')
    expect(packageJson).not.toHaveProperty('productName')
  })
})
