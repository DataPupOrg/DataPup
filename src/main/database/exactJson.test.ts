import { expect, it } from 'vitest'
import { parseExact } from './exactJson'

it('keeps long numbers as text and short ones as numbers', () => {
  const text =
    '{"id":18446744073709551615,"ids":[9007199254740993],"price":12345678901234567.89,"n":-1.5}'
  expect(parseExact(text)).toEqual({
    id: '18446744073709551615',
    ids: ['9007199254740993'],
    price: '12345678901234567.89',
    n: -1.5
  })
})

it('leaves long floats and text alone', () => {
  const row = { ratio: 0.30000000000000004, name: '9007199254740993', none: null }
  expect(parseExact(JSON.stringify(row))).toEqual(row)
  expect(parseExact('{"max":1.7976931348623157e308}')).toEqual({ max: Number.MAX_VALUE })
})
