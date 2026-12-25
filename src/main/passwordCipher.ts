import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

export interface OsCipher {
  isEncryptionAvailable(): Promise<boolean>
  encryptString(plainText: string): Promise<Buffer>
  decryptString(encrypted: Buffer): Promise<string>
}

const OS_PREFIX = 'safe:'
const LOCAL_PREFIX = 'local:'
const IV_LENGTH = 12
const TAG_LENGTH = 16

/**
 * Encrypts secrets with the OS keychain, or with a random key kept on this
 * computer when there is no keychain. Values without a prefix come from older
 * releases, whose key can be guessed. They are only ever read. An empty secret,
 * such as the password of a SQLite file, is stored as it is, so it never makes
 * macOS ask for access to the keychain.
 */
export function createPasswordCipher(
  legacyKey: string,
  osCipher: OsCipher,
  getLocalKey: () => Buffer
) {
  const encryptLocal = (text: string): string => {
    const iv = randomBytes(IV_LENGTH)
    const cipher = createCipheriv('aes-256-gcm', getLocalKey(), iv)
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
  }

  const decryptLocal = (value: string): string => {
    const data = Buffer.from(value, 'base64')
    const decipher = createDecipheriv('aes-256-gcm', getLocalKey(), data.subarray(0, IV_LENGTH), {
      authTagLength: TAG_LENGTH
    })
    decipher.setAuthTag(data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH))
    const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH)
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
  }

  const decryptLegacy = (value: string): string => {
    const [ivHex, encrypted] = value.split(':')
    const key = Buffer.from(legacyKey.slice(0, 32))
    const decipher = createDecipheriv('aes-256-cbc', key, Buffer.from(ivHex, 'hex'))
    return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8')
  }

  return {
    /** Whether a value should be encrypted again with the best key available now. */
    isOutdated: async (value: string): Promise<boolean> =>
      value !== '' &&
      !value.startsWith(OS_PREFIX) &&
      (!value.startsWith(LOCAL_PREFIX) || (await osCipher.isEncryptionAvailable())),

    async encrypt(text: string): Promise<string> {
      if (text === '') return ''
      return (await osCipher.isEncryptionAvailable())
        ? OS_PREFIX + (await osCipher.encryptString(text)).toString('base64')
        : LOCAL_PREFIX + encryptLocal(text)
    },

    async decrypt(value: string): Promise<string> {
      if (value === '') return ''
      if (value.startsWith(OS_PREFIX)) {
        return osCipher.decryptString(Buffer.from(value.slice(OS_PREFIX.length), 'base64'))
      }
      if (value.startsWith(LOCAL_PREFIX)) return decryptLocal(value.slice(LOCAL_PREFIX.length))
      return decryptLegacy(value)
    }
  }
}
