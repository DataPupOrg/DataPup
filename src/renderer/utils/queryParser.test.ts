import { expect, test } from 'vitest'
import {
  addLimitToQuery,
  hasLimitClause,
  isSelectQuery,
  maskCommentsAndStrings,
  mightReturnLargeResultSet
} from './queryParser'

test('maskCommentsAndStrings keeps length and blanks comments and string contents', () => {
  const query = "SELECT 'a--b', `c` /* x */ FROM t -- tail"
  const masked = maskCommentsAndStrings(query)
  expect(masked.length).toBe(query.length)
  expect(masked).toBe("SELECT '    ', ` `         FROM t        ")
})

test('maskCommentsAndStrings handles doubled quotes and unterminated input', () => {
  expect(maskCommentsAndStrings("'it''s' x")).toBe("'  '' ' x")
  expect(maskCommentsAndStrings("a 'open")).toBe("a '    ")
  expect(maskCommentsAndStrings('a /* open')).toBe('a        ')
})

test('isSelectQuery ignores leading comments and whitespace', () => {
  expect(isSelectQuery('  select 1')).toBe(true)
  expect(isSelectQuery('WITH x AS (SELECT 1) SELECT * FROM x')).toBe(true)
  expect(isSelectQuery('-- note\nSELECT 1')).toBe(true)
  expect(isSelectQuery('/* note */ SELECT 1')).toBe(true)
  expect(isSelectQuery('-- SELECT 1\nDELETE FROM t')).toBe(false)
  expect(isSelectQuery('UPDATE t SET a = 1')).toBe(false)
})

test('hasLimitClause ignores LIMIT inside comments and strings', () => {
  expect(hasLimitClause('SELECT * FROM t limit 10')).toBe(true)
  expect(hasLimitClause('SELECT * FROM t -- LIMIT 10')).toBe(false)
  expect(hasLimitClause("SELECT * FROM t WHERE a = 'LIMIT 10'")).toBe(false)
  expect(hasLimitClause('SELECT rate_limit FROM t')).toBe(false)
})

test('addLimitToQuery appends a limit to plain selects', () => {
  expect(addLimitToQuery('SELECT * FROM t', 100)).toBe('SELECT * FROM t LIMIT 100')
  expect(addLimitToQuery('  SELECT * FROM t ;  ', 100)).toBe('SELECT * FROM t LIMIT 100')
})

test('addLimitToQuery leaves non-selects and limited queries untouched', () => {
  expect(addLimitToQuery('DELETE FROM t', 100)).toBe('DELETE FROM t')
  expect(addLimitToQuery('SELECT * FROM t LIMIT 5', 100)).toBe('SELECT * FROM t LIMIT 5')
})

test('addLimitToQuery places the limit before trailing comments', () => {
  expect(addLimitToQuery('SELECT * FROM t -- note', 100)).toBe('SELECT * FROM t LIMIT 100')
  expect(addLimitToQuery('SELECT * FROM t; -- note', 100)).toBe('SELECT * FROM t LIMIT 100')
  expect(addLimitToQuery('SELECT * FROM t /* a */;', 100)).toBe('SELECT * FROM t LIMIT 100')
  expect(addLimitToQuery('-- head\nSELECT * FROM t -- LIMIT 5', 100)).toBe(
    '-- head\nSELECT * FROM t LIMIT 100'
  )
})

test('addLimitToQuery keeps semicolons and comment markers inside strings', () => {
  expect(addLimitToQuery("SELECT * FROM t WHERE a = ';--'", 100)).toBe(
    "SELECT * FROM t WHERE a = ';--' LIMIT 100"
  )
})

test('mightReturnLargeResultSet flags unbounded selects', () => {
  expect(mightReturnLargeResultSet('SELECT * FROM t')).toBe(true)
  expect(mightReturnLargeResultSet('SELECT * FROM t LIMIT 5')).toBe(false)
  expect(mightReturnLargeResultSet('SELECT count(id) FROM t')).toBe(false)
  expect(mightReturnLargeResultSet('SELECT id FROM t')).toBe(true)
  expect(mightReturnLargeResultSet("SELECT id FROM t WHERE a = 'max'")).toBe(true)
  expect(mightReturnLargeResultSet('INSERT INTO t VALUES (1)')).toBe(false)
})

test.each([
  'WITH s AS (SELECT * FROM t) INSERT INTO copy SELECT * FROM s',
  'WITH s AS (SELECT * FROM t) UPDATE t SET a = 1 FROM s',
  'WITH s AS (SELECT * FROM t) DELETE FROM t USING s',
  'SELECT * INTO copy FROM t',
  'SELECT * FROM t FOR UPDATE'
])('never limits %s', (query) => {
  expect(mightReturnLargeResultSet(query)).toBe(false)
  expect(addLimitToQuery(query, 100)).toBe(query)
})

test('still limits selects that only mention writes in names or strings', () => {
  expect(mightReturnLargeResultSet("SELECT updated_at FROM t WHERE a = 'delete'")).toBe(true)
  expect(mightReturnLargeResultSet('SELECT "insert" FROM t')).toBe(true)
})
