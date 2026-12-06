import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

export interface OsCipher {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

const OS_PREFIX = 'safe:'

/**
 * Encrypts secrets with the OS keychain when it is available and falls back
 * to the legacy AES key otherwise. Values written by either scheme stay
 * readable: keychain values carry the `safe:` prefix, legacy values are
 * `<iv hex>:<ciphertext hex>`.
 */
export function createPasswordCipher(legacyKey: string, osCipher: OsCipher) {
  const key = Buffer.from(legacyKey.slice(0, 32))

  const encryptLegacy = (text: string): string => {
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-cbc', key, iv)
    return iv.toString('hex') + ':' + cipher.update(text, 'utf8', 'hex') + cipher.final('hex')
  }

  const decryptLegacy = (value: string): string => {
    const [ivHex, encrypted] = value.split(':')
    const decipher = createDecipheriv('aes-256-cbc', key, Buffer.from(ivHex, 'hex'))
    return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8')
  }

  return {
    isLegacy: (value: string): boolean => !value.startsWith(OS_PREFIX),

    encrypt(text: string): string {
      if (!osCipher.isEncryptionAvailable()) return encryptLegacy(text)
      return OS_PREFIX + osCipher.encryptString(text).toString('base64')
    },

    decrypt(value: string): string {
      if (!value.startsWith(OS_PREFIX)) return decryptLegacy(value)
      return osCipher.decryptString(Buffer.from(value.slice(OS_PREFIX.length), 'base64'))
    }
  }
}
