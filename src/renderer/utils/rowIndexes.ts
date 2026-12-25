/**
 * Pending changes in the table view are keyed by row position, with cells
 * keyed as `<row>-<column>`. These move them down when a row is added on top.
 */
export function shiftCellKeys<T>(cells: Map<string, T>): Map<string, T> {
  return new Map(
    Array.from(cells, ([key, value]) => {
      const separator = key.indexOf('-')
      const row = parseInt(key.slice(0, separator))
      return [`${row + 1}${key.slice(separator)}`, value]
    })
  )
}

export function shiftRowKeys<T>(rows: Map<number, T>): Map<number, T> {
  return new Map(Array.from(rows, ([row, value]) => [row + 1, value]))
}

export function shiftRowSet(rows: Set<number>): Set<number> {
  return new Set(Array.from(rows, (row) => row + 1))
}
