import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toCSV } from './exportData.ts'

test('toCSV writes a header row and one line per record', () => {
  assert.equal(
    toCSV([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' }
    ]),
    'id,name\n1,a\n2,b'
  )
})

test('toCSV writes null and undefined as empty fields', () => {
  assert.equal(toCSV([{ a: null, b: undefined, c: 0, d: false }]), 'a,b,c,d\n,,0,false')
})

test('toCSV quotes fields containing commas, quotes and line breaks', () => {
  assert.equal(toCSV([{ a: 'x,y', b: 'say "hi"' }]), 'a,b\n"x,y","say ""hi"""')
  assert.equal(toCSV([{ a: 'l1\nl2', b: 'l1\rl2' }]), 'a,b\n"l1\nl2","l1\rl2"')
})

test('toCSV quotes header names when needed', () => {
  assert.equal(toCSV([{ 'count(a, b)': 1 }]), '"count(a, b)"\n1')
})

test('toCSV serializes objects, arrays and dates', () => {
  assert.equal(
    toCSV([{ o: { k: 'v' }, arr: [1, 2], d: new Date('2024-01-02T03:04:05.000Z') }]),
    'o,arr,d\n"{""k"":""v""}","[1,2]",2024-01-02T03:04:05.000Z'
  )
})
