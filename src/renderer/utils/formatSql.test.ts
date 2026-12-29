import { expect, test } from 'vitest'
import { formatSql } from './formatSql'

test('formatSql puts clauses on their own lines', () => {
  expect(formatSql('select id,name from t where id=1', 'sqlite')).toBe(
    'select\n  id,\n  name\nfrom\n  t\nwhere\n  id = 1'
  )
})

test.each([
  ['postgresql', "select meta->>'a' from t where id = any($1)"],
  ['mysql', 'select `a b` from t'],
  ['clickhouse', 'select * from t final prewhere id = 1'],
  ['duckdb', "select * from read_csv('a.csv')"]
])('formatSql keeps the meaning of %s syntax', (type, sql) => {
  const squash = (text: string) => text.replace(/\s/g, '')
  expect(squash(formatSql(sql, type))).toBe(squash(sql))
})

test('formatSql throws on SQL it cannot read', () => {
  expect(() => formatSql('select (', 'postgresql')).toThrow()
})
