import { expect, test } from 'vitest'
import { cellText } from '../../shared/cellText'
import { parseCellText } from './cellValue'

test.each([
  [null, ''],
  [undefined, ''],
  [0, '0'],
  [false, 'false'],
  [{ a: [1] }, '{"a":[1]}'],
  [['x', 'y'], '["x","y"]'],
  [new Uint8Array([1, 255]), '0x01ff']
])('cellText shows %j as %s', (value, text) => {
  expect(cellText(value)).toBe(text)
})

test('parseCellText keeps text as typed', () => {
  for (const text of ['1.10', '00420', 'true', '{"a": 1}', '12345678901234567890']) {
    expect(parseCellText(text, 'old')).toBe(text)
    expect(parseCellText(text, null)).toBe(text)
  }
})

test('parseCellText keeps the type of the number or boolean it replaces', () => {
  expect(parseCellText('1.05', 2.5)).toBe(1.05)
  expect(parseCellText('-3', 1)).toBe(-3)
  expect(parseCellText('False', true)).toBe(false)
  expect(parseCellText('true', 0)).toBe(true)
})

test('parseCellText does not round numbers that are too long', () => {
  for (const text of ['9007199254740993', '1234567890123.4567']) {
    expect(parseCellText(text, 1)).toBe(text)
  }
})

test('parseCellText turns typed bytes back into bytes', () => {
  const original = new Uint8Array([1, 255])
  expect(parseCellText(cellText(original), new Uint8Array())).toEqual(original)
  expect(parseCellText('0x', original)).toEqual(new Uint8Array())
})
