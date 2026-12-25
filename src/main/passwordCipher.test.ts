import { expect, test } from 'vitest'
import { createPasswordCipher } from './passwordCipher'
import type { OsCipher } from './passwordCipher'

const KEY_A = 'a'.repeat(64)
const KEY_B = 'b'.repeat(64)
const LOCAL_KEY = Buffer.alloc(32, 1)

const getLocalKey = () => LOCAL_KEY

const fakeKeychain = (available: boolean): OsCipher => ({
  isEncryptionAvailable: () => available,
  encryptString: (text) => Buffer.from(text, 'utf8').reverse(),
  decryptString: (encrypted) => Buffer.from(encrypted).reverse().toString('utf8')
})

test('uses the keychain when it is available', () => {
  const cipher = createPasswordCipher(KEY_A, fakeKeychain(true), getLocalKey)
  const stored = cipher.encrypt('p@ss:word')
  expect(stored).toMatch(/^safe:/)
  expect(cipher.decrypt(stored)).toBe('p@ss:word')
})

test('keychain values do not depend on the legacy key', () => {
  const stored = createPasswordCipher(KEY_A, fakeKeychain(true), getLocalKey).encrypt('secret')
  expect(createPasswordCipher(KEY_B, fakeKeychain(true), getLocalKey).decrypt(stored)).toBe(
    'secret'
  )
})

test('uses the local key without a keychain', () => {
  const cipher = createPasswordCipher(KEY_A, fakeKeychain(false), getLocalKey)
  const stored = cipher.encrypt('secret')
  expect(stored).toMatch(/^local:/)
  expect(cipher.decrypt(stored)).toBe('secret')

  const otherKey = createPasswordCipher(KEY_A, fakeKeychain(false), () => Buffer.alloc(32, 2))
  expect(() => otherKey.decrypt(stored)).toThrow()
})

test('knows which values to encrypt again', () => {
  const withKeychain = createPasswordCipher(KEY_A, fakeKeychain(true), getLocalKey)
  const without = createPasswordCipher(KEY_A, fakeKeychain(false), getLocalKey)
  const outdated = (value: string) => [withKeychain.isOutdated(value), without.isOutdated(value)]

  expect(outdated('safe:AA==')).toEqual([false, false])
  expect(outdated('local:AA==')).toEqual([true, false])
  expect(outdated('0707:abcd')).toEqual([true, true])
})

test('round-trips empty and unicode values in both formats', () => {
  for (const available of [true, false]) {
    const cipher = createPasswordCipher(KEY_A, fakeKeychain(available), getLocalKey)
    for (const value of ['', 'pässwörd 🔑']) {
      expect(cipher.decrypt(cipher.encrypt(value))).toBe(value)
    }
  }
})
