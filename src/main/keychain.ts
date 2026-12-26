import { safeStorage } from 'electron'
import type { OsCipher } from './passwordCipher'

const isMac = process.platform === 'darwin'

/**
 * macOS can ask the user to allow access to the keychain. The synchronous calls
 * freeze the app until they answer, so a Mac uses the asynchronous ones. Linux
 * must not, because they report a keychain even when there is only a fixed key.
 */
export const keychain: OsCipher = isMac
  ? {
      isEncryptionAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
      encryptString: (text) => safeStorage.encryptStringAsync(text),
      decryptString: async (encrypted) => (await safeStorage.decryptStringAsync(encrypted)).result
    }
  : {
      isEncryptionAvailable: async () => safeStorage.isEncryptionAvailable(),
      encryptString: async (text) => safeStorage.encryptString(text),
      decryptString: async (encrypted) => safeStorage.decryptString(encrypted)
    }
