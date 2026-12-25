import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportToCSV, exportToJSON, exportToSQL, toCSV } from './exportData'

let downloaded: Blob | undefined
const link = { href: '', download: '', click: vi.fn() }

beforeEach(() => {
  downloaded = undefined
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    downloaded = blob as Blob
    return 'blob:test'
  })
  vi.stubGlobal('document', {
    createElement: () => link,
    body: { appendChild: vi.fn(), removeChild: vi.fn() }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('exportToCSV', () => {
  it('quotes commas, quotes and newlines, and leaves nulls empty', async () => {
    exportToCSV([{ id: 1, note: 'a, "b"\nc', missing: null }], 'users.csv')

    expect(await downloaded!.text()).toBe('id,note,missing\n1,"a, ""b""\nc",')
    expect(link.download).toBe('users.csv')
  })

  it('does nothing without rows', () => {
    exportToCSV([])
    expect(downloaded).toBeUndefined()
  })
})

describe('toCSV', () => {
  it('quotes carriage returns and header names', () => {
    expect(toCSV([{ 'count(a, b)': 'l1\rl2' }])).toBe('"count(a, b)"\n"l1\rl2"')
  })

  it('writes objects and arrays as JSON and dates as ISO strings', () => {
    const row = { o: { k: 'v' }, list: [1, 2], at: new Date('2024-01-02T03:04:05.000Z') }
    expect(toCSV([row])).toBe('o,list,at\n"{""k"":""v""}","[1,2]",2024-01-02T03:04:05.000Z')
  })

  it('keeps zero and false', () => {
    expect(toCSV([{ a: 0, b: false, c: undefined }])).toBe('a,b,c\n0,false,')
  })
})

describe('exportToJSON', () => {
  it('writes the rows as JSON', async () => {
    const rows = [{ id: 1, tags: ['a'] }]
    exportToJSON(rows)
    expect(JSON.parse(await downloaded!.text())).toEqual(rows)
  })
})

describe('exportToSQL', () => {
  it('escapes values by type', async () => {
    exportToSQL([{ id: 1, name: "O'Brien", active: true, note: null }], 'users')
    expect(await downloaded!.text()).toBe(
      "INSERT INTO users (id, name, active, note) VALUES (1, 'O''Brien', TRUE, NULL);"
    )
  })
})
