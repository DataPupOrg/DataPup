import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addLimitToQuery,
  getLimitFromQuery,
  hasLimitClause,
  isSelectQuery,
  maskCommentsAndStrings,
  mightReturnLargeResultSet
} from './queryParser.ts'

test('maskCommentsAndStrings keeps length and blanks comments and string contents', () => {
  const query = "SELECT 'a--b', `c` /* x */ FROM t -- tail"
  const masked = maskCommentsAndStrings(query)
  assert.equal(masked.length, query.length)
  assert.equal(masked, "SELECT '    ', ` `         FROM t        ")
})

test('maskCommentsAndStrings handles doubled quotes and unterminated input', () => {
  assert.equal(maskCommentsAndStrings("'it''s' x"), "'  '' ' x")
  assert.equal(maskCommentsAndStrings("a 'open"), "a '    ")
  assert.equal(maskCommentsAndStrings('a /* open'), 'a        ')
})

test('isSelectQuery ignores leading comments and whitespace', () => {
  assert.equal(isSelectQuery('  select 1'), true)
  assert.equal(isSelectQuery('WITH x AS (SELECT 1) SELECT * FROM x'), true)
  assert.equal(isSelectQuery('-- note\nSELECT 1'), true)
  assert.equal(isSelectQuery('/* note */ SELECT 1'), true)
  assert.equal(isSelectQuery('-- SELECT 1\nDELETE FROM t'), false)
  assert.equal(isSelectQuery('UPDATE t SET a = 1'), false)
})

test('hasLimitClause ignores LIMIT inside comments and strings', () => {
  assert.equal(hasLimitClause('SELECT * FROM t limit 10'), true)
  assert.equal(hasLimitClause('SELECT * FROM t -- LIMIT 10'), false)
  assert.equal(hasLimitClause("SELECT * FROM t WHERE a = 'LIMIT 10'"), false)
  assert.equal(hasLimitClause('SELECT rate_limit FROM t'), false)
})

test('getLimitFromQuery returns the limit value', () => {
  assert.equal(getLimitFromQuery('SELECT * FROM t LIMIT 25'), 25)
  assert.equal(getLimitFromQuery('SELECT * FROM t /* LIMIT 5 */'), null)
})

test('addLimitToQuery appends a limit to plain selects', () => {
  assert.equal(addLimitToQuery('SELECT * FROM t', 100), 'SELECT * FROM t LIMIT 100')
  assert.equal(addLimitToQuery('  SELECT * FROM t ;  ', 100), 'SELECT * FROM t LIMIT 100')
})

test('addLimitToQuery leaves non-selects and limited queries untouched', () => {
  assert.equal(addLimitToQuery('DELETE FROM t', 100), 'DELETE FROM t')
  assert.equal(addLimitToQuery('SELECT * FROM t LIMIT 5', 100), 'SELECT * FROM t LIMIT 5')
})

test('addLimitToQuery places the limit before trailing comments', () => {
  assert.equal(addLimitToQuery('SELECT * FROM t -- note', 100), 'SELECT * FROM t LIMIT 100')
  assert.equal(addLimitToQuery('SELECT * FROM t; -- note', 100), 'SELECT * FROM t LIMIT 100')
  assert.equal(addLimitToQuery('SELECT * FROM t /* a */;', 100), 'SELECT * FROM t LIMIT 100')
  assert.equal(
    addLimitToQuery('-- head\nSELECT * FROM t -- LIMIT 5', 100),
    '-- head\nSELECT * FROM t LIMIT 100'
  )
})

test('addLimitToQuery keeps semicolons and comment markers inside strings', () => {
  assert.equal(
    addLimitToQuery("SELECT * FROM t WHERE a = ';--'", 100),
    "SELECT * FROM t WHERE a = ';--' LIMIT 100"
  )
})

test('mightReturnLargeResultSet', () => {
  assert.equal(mightReturnLargeResultSet('SELECT * FROM t'), true)
  assert.equal(mightReturnLargeResultSet('SELECT * FROM t LIMIT 5'), false)
  assert.equal(mightReturnLargeResultSet('SELECT count(id) FROM t'), false)
  assert.equal(mightReturnLargeResultSet('SELECT id FROM t'), true)
  assert.equal(mightReturnLargeResultSet("SELECT id FROM t WHERE a = 'max'"), true)
  assert.equal(mightReturnLargeResultSet('INSERT INTO t VALUES (1)'), false)
})
