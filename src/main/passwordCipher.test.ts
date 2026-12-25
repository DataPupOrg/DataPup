import { expect, test } from 'vitest'
import { createPasswordCipher } from './passwordCipher'
import type { OsCipher } from './passwordCipher'

const KEY_A = 'a'.repeat(64)
const KEY_B = 'b'.repeat(64)
const LOCAL_KEY = Buffer.alloc(32, 1)

const getLocalKey = () => LOCAL_KEY

const fakeKeychain = (available: boolean): OsCipher => ({
  isEncryptionAvailable: async () => available,
  encryptString: async (text) => Buffer.from(text, 'utf8').reverse(),
  decryptString: async (encrypted) => Buffer.from(encrypted).reverse().toString('utf8')
})

test('uses the keychain when it is available', async () => {
  const cipher = createPasswordCipher(KEY_A, fakeKeychain(true), getLocalKey)
  const stored = await cipher.encrypt('p@ss:word')
  expect(stored).toMatch(/^safe:/)
  expect(await cipher.decrypt(stored)).toBe('p@ss:word')
})

test('keychain values do not depend on the legacy key', async () => {
  const stored = await createPasswordCipher(KEY_A, fakeKeychain(true), getLocalKey).encrypt(
    'secret'
  )
  expect(await createPasswordCipher(KEY_B, fakeKeychain(true), getLocalKey).decrypt(stored)).toBe(
    'secret'
  )
})

test('uses the local key without a keychain', async () => {
  const cipher = createPasswordCipher(KEY_A, fakeKeychain(false), getLocalKey)
  const stored = await cipher.encrypt('secret')
  expect(stored).toMatch(/^local:/)
  expect(await cipher.decrypt(stored)).toBe('secret')

  const otherKey = createPasswordCipher(KEY_A, fakeKeychain(false), () => Buffer.alloc(32, 2))
  await expect(otherKey.decrypt(stored)).rejects.toThrow()
})

test('knows which values to encrypt again', async () => {
  const withKeychain = createPasswordCipher(KEY_A, fakeKeychain(true), getLocalKey)
  const without = createPasswordCipher(KEY_A, fakeKeychain(false), getLocalKey)
  const outdated = (value: string) =>
    Promise.all([withKeychain.isOutdated(value), without.isOutdated(value)])

  expect(await outdated('safe:AA==')).toEqual([false, false])
  expect(await outdated('local:AA==')).toEqual([true, false])
  expect(await outdated('0707:abcd')).toEqual([true, true])
})

test('round-trips empty and unicode values in both formats', async () => {
  for (const available of [true, false]) {
    const cipher = createPasswordCipher(KEY_A, fakeKeychain(available), getLocalKey)
    for (const value of ['', 'pässwörd 🔑']) {
      expect(await cipher.decrypt(await cipher.encrypt(value))).toBe(value)
    }
  }
})

test('leaves the keychain alone when there is nothing to protect', async () => {
  const unused = async () => {
    throw new Error('asked for the keychain')
  }
  const cipher = createPasswordCipher(
    KEY_A,
    { isEncryptionAvailable: unused, encryptString: unused, decryptString: unused },
    getLocalKey
  )

  expect(await cipher.encrypt('')).toBe('')
  expect(await cipher.decrypt('')).toBe('')
  expect(await cipher.isOutdated('')).toBe(false)
})
