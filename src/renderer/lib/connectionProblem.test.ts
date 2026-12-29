import { describe, expect, it } from 'vitest'
import { describeConnectionProblem } from './connectionProblem'

const server = {
  type: 'postgresql',
  host: 'db.internal',
  port: 5432,
  database: 'shop',
  username: 'pup'
}
const file = { type: 'sqlite', host: '', port: 0, database: '/tmp/shop.db', username: '' }

describe('describeConnectionProblem', () => {
  it.each([
    ['getaddrinfo ENOTFOUND db.internal', "I can't find db.internal"],
    ['connect ECONNREFUSED 10.0.0.1:5432', 'Nothing answered at db.internal:5432'],
    ['timeout expired', 'No answer from db.internal:5432'],
    ['connect ETIMEDOUT', 'No answer from db.internal:5432'],
    [
      'The saved password can no longer be read. Edit the connection and enter it again.',
      "I can't read the saved password"
    ],
    ['self-signed certificate', "I can't verify the certificate of db.internal"],
    [
      "Hostname/IP does not match certificate's altnames",
      "I can't verify the certificate of db.internal"
    ],
    ["authentication needs the server's RSA public key", 'This server needs a secure connection'],
    ['The server does not support SSL connections', 'The secure connection failed'],
    ['password authentication failed for user "pup"', "PostgreSQL didn't accept the login"],
    ["Access denied for user 'pup'@'localhost'", "PostgreSQL didn't accept the login"],
    ['role "pup" does not exist', "PostgreSQL didn't accept the login"],
    ['database "shop" does not exist', 'There is no database called shop'],
    ["Unknown database 'shop'", 'There is no database called shop']
  ])('explains "%s"', (message, title) => {
    expect(describeConnectionProblem(message, server).title).toBe(title)
  })

  it.each([
    ['File not found: /tmp/shop.db', "I can't find that file"],
    ['file is not a database', "That file isn't a SQLite database"],
    ['Could not set lock on file', 'Another program has this file open']
  ])('explains "%s" for a file', (message, title) => {
    expect(describeConnectionProblem(message, file).title).toBe(title)
  })

  it('keeps the original message when the cause is unknown', () => {
    expect(describeConnectionProblem('too many clients', server).detail).toBe('too many clients')
  })
})
