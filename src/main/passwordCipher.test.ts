import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPasswordCipher } from './passwordCipher.ts'
import type { OsCipher } from './passwordCipher.ts'

const KEY_A = 'a'.repeat(64)
const KEY_B = 'b'.repeat(64)

const fakeKeychain = (available: boolean): OsCipher => ({
  isEncryptionAvailable: () => available,
  encryptString: (text) => Buffer.from(text, 'utf8').reverse(),
  decryptString: (encrypted) => Buffer.from(encrypted).reverse().toString('utf8')
})

test('uses the keychain when it is available', () => {
  const cipher = createPasswordCipher(KEY_A, fakeKeychain(true))
  const stored = cipher.encrypt('p@ss:word')
  assert.ok(stored.startsWith('safe:'))
  assert.equal(cipher.isLegacy(stored), false)
  assert.equal(cipher.decrypt(stored), 'p@ss:word')
})

test('keychain values do not depend on the legacy key', () => {
  const stored = createPasswordCipher(KEY_A, fakeKeychain(true)).encrypt('secret')
  assert.equal(createPasswordCipher(KEY_B, fakeKeychain(true)).decrypt(stored), 'secret')
})

test('falls back to the legacy format without a keychain', () => {
  const cipher = createPasswordCipher(KEY_A, fakeKeychain(false))
  const stored = cipher.encrypt('secret')
  assert.match(stored, /^[0-9a-f]{32}:[0-9a-f]+$/)
  assert.equal(cipher.isLegacy(stored), true)
  assert.equal(cipher.decrypt(stored), 'secret')
})

test('reads legacy values after the keychain becomes available', () => {
  const stored = createPasswordCipher(KEY_A, fakeKeychain(false)).encrypt('secret')
  assert.equal(createPasswordCipher(KEY_A, fakeKeychain(true)).decrypt(stored), 'secret')
})

test('legacy values written with another key are rejected or unreadable', () => {
  const stored = createPasswordCipher(KEY_A, fakeKeychain(false)).encrypt('secret')
  const other = createPasswordCipher(KEY_B, fakeKeychain(false))
  let decrypted: string | undefined
  try {
    decrypted = other.decrypt(stored)
  } catch {
    decrypted = undefined
  }
  assert.notEqual(decrypted, 'secret')
})

test('round-trips empty and unicode values in both formats', () => {
  for (const available of [true, false]) {
    const cipher = createPasswordCipher(KEY_A, fakeKeychain(available))
    for (const value of ['', 'pässwörd 🔑']) {
      assert.equal(cipher.decrypt(cipher.encrypt(value)), value)
    }
  }
})
