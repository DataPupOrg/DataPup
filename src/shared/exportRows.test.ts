import { describe, expect, it } from 'vitest'
import { createSerializer, serializeRows } from './exportRows'

describe('CSV', () => {
  it('quotes carriage returns and header names', () => {
    expect(serializeRows([{ 'count(a, b)': 'l1\rl2' }], 'csv')).toBe('"count(a, b)"\n"l1\rl2"\n')
  })

  it('writes objects as JSON, dates as ISO strings and binary data as hex', () => {
    const row = {
      o: { k: 'v' },
      list: [1, 2],
      at: new Date('2024-01-02T03:04:05.000Z'),
      file: new Uint8Array([0, 255])
    }
    expect(serializeRows([row], 'csv')).toBe(
      'o,list,at,file\n"{""k"":""v""}","[1,2]",2024-01-02T03:04:05.000Z,0x00ff\n'
    )
  })

  it('tells zero, false, empty text and NULL apart', () => {
    expect(serializeRows([{ a: 0, b: false, c: '', d: null }], 'csv')).toBe(
      'a,b,c,d\n0,false,"",\n'
    )
  })
})

describe('JSON', () => {
  it('keeps values, and writes what JSON lacks as text', () => {
    const row = { id: 1, tags: ['a'], none: null, file: Buffer.from([1, 255]), ratio: NaN }
    expect(JSON.parse(serializeRows([row], 'json'))).toEqual([
      { id: 1, tags: ['a'], none: null, file: '0x01ff', ratio: 'NaN' }
    ])
  })

  it('writes an empty list without rows', () => {
    expect(JSON.parse(serializeRows([], 'json'))).toEqual([])
  })
})

it.each(['csv', 'json'] as const)('writes the same %s in batches as at once', (format) => {
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }]
  const serializer = createSerializer(format)
  const batches = [rows.slice(0, 2), [], rows.slice(2), []].map((batch) => serializer.batch(batch))
  expect(batches.join('') + serializer.end()).toBe(serializeRows(rows, format))
})
