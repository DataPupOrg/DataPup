import { describe, expect, it } from 'vitest'
import { shiftCellKeys, shiftRowKeys, shiftRowSet } from './rowIndexes'

describe('row index shifting', () => {
  it('moves edited cells down and keeps column names with dashes', () => {
    const cells = new Map([
      ['0-name', 'a'],
      ['1-name', 'b'],
      ['9-unit-price', 'c']
    ])
    expect([...shiftCellKeys(cells)]).toEqual([
      ['1-name', 'a'],
      ['2-name', 'b'],
      ['10-unit-price', 'c']
    ])
  })

  it('moves deleted, selected and cloned rows down', () => {
    expect([...shiftRowSet(new Set([0, 4]))]).toEqual([1, 5])
    expect([...shiftRowKeys(new Map([[7, { id: 1 }]]))]).toEqual([[8, { id: 1 }]])
  })
})
