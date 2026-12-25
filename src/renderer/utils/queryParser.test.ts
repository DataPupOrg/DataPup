import { describe, expect, it } from 'vitest'
import {
  addLimitToQuery,
  hasLimitClause,
  isSelectQuery,
  mightReturnLargeResultSet
} from './queryParser'

describe('isSelectQuery', () => {
  it.each(['SELECT 1', '  select * from users', 'WITH a AS (SELECT 1) SELECT * FROM a'])(
    'accepts %s',
    (query) => expect(isSelectQuery(query)).toBe(true)
  )

  it.each(['INSERT INTO users VALUES (1)', 'DROP TABLE users', ''])('rejects "%s"', (query) =>
    expect(isSelectQuery(query)).toBe(false)
  )
})

describe('hasLimitClause', () => {
  it('finds a LIMIT in any case', () => {
    expect(hasLimitClause('SELECT * FROM users limit 10')).toBe(true)
  })

  it('ignores columns whose name contains limit', () => {
    expect(hasLimitClause('SELECT rate_limit FROM users')).toBe(false)
  })
})

describe('addLimitToQuery', () => {
  it('appends a limit and drops the trailing semicolon', () => {
    expect(addLimitToQuery('SELECT * FROM users; ', 100)).toBe('SELECT * FROM users LIMIT 100')
  })

  it.each(['SELECT * FROM users LIMIT 5', 'DELETE FROM users'])('leaves %s unchanged', (query) =>
    expect(addLimitToQuery(query, 100)).toBe(query)
  )
})

describe('mightReturnLargeResultSet', () => {
  it.each([
    ['SELECT * FROM users', true],
    ['SELECT id FROM users', true],
    ['SELECT * FROM users LIMIT 5', false],
    ['SELECT COUNT(*) FROM users', false],
    ['UPDATE users SET id = 1', false]
  ])('%s -> %s', (query, expected) => expect(mightReturnLargeResultSet(query)).toBe(expected))
})
