import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { writeExport } from './exportFile'

let folder: string
let path: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'datapup-'))
  path = join(folder, 'treats.csv')
})

afterEach(() => rmSync(folder, { recursive: true }))

it('writes each batch and reports the rows so far', async () => {
  const progress: number[] = []
  const rows = await writeExport(
    path,
    'csv',
    async (onRows) => {
      await onRows([{ id: 1 }, { id: 2 }])
      await onRows([{ id: 3 }])
    },
    (count) => progress.push(count)
  )

  expect(rows).toBe(3)
  expect(progress).toEqual([2, 3])
  expect(readFileSync(path, 'utf8')).toBe('id\n1\n2\n3\n')
  expect(readdirSync(folder)).toEqual(['treats.csv'])
})

it('keeps the file that was there when the export fails', async () => {
  writeFileSync(path, 'last week')
  const read = async (onRows: (rows: object[]) => Promise<void>) => {
    await onRows([{ id: 1 }])
    throw new Error('Connection lost')
  }

  await expect(writeExport(path, 'csv', read as any)).rejects.toThrow('Connection lost')
  expect(readFileSync(path, 'utf8')).toBe('last week')
  expect(readdirSync(folder)).toEqual(['treats.csv'])
})
