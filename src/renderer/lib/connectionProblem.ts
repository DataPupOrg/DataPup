import type { Connection } from '../types/connection'
import { getDatabaseType } from './databaseTypes'

export interface ConnectionProblem {
  title: string
  detail: string
}

type Target = Pick<Connection, 'type' | 'host' | 'port' | 'database' | 'username'>

function describeFileProblem(message: string, target: Target, label: string): ConnectionProblem {
  if (/file not found/i.test(message)) {
    return {
      title: "I can't find that file",
      detail: `It may have been moved or renamed: ${target.database}`
    }
  }
  if (/not a database|not a valid duckdb|encrypted/i.test(message)) {
    return {
      title: `That file isn't a ${label} database`,
      detail: 'Check that you picked the right file and database type.'
    }
  }
  if (/lock/i.test(message)) {
    return {
      title: 'Another program has this file open',
      detail: 'Close it there, then try again.'
    }
  }
  return { title: "I couldn't open that database", detail: message }
}

/** Says what went wrong with a connection and what to check, from the driver's message. */
export function describeConnectionProblem(message: string, target: Target): ConnectionProblem {
  const { label, fileExtensions } = getDatabaseType(target.type)
  if (fileExtensions) return describeFileProblem(message, target, label)

  if (/saved password can no longer be read/.test(message)) {
    return {
      title: "I can't read the saved password",
      detail: 'Edit the connection and enter the password again.'
    }
  }

  const address = `${target.host}:${target.port}`

  if (/RSA public key/.test(message)) {
    return {
      title: 'This server needs a secure connection',
      detail: 'Turn on "Use secure connection (SSL/TLS)", then try again.'
    }
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(message)) {
    return {
      title: `I can't find ${target.host}`,
      detail: "Check the host for typos. If it sits behind a VPN, check that you're connected."
    }
  }
  if (/ECONNREFUSED/.test(message)) {
    return {
      title: `Nothing answered at ${address}`,
      detail: `Check that ${label} is running and that the port is right.`
    }
  }
  if (/timed? ?out|timeout|EHOSTUNREACH|ENETUNREACH/i.test(message)) {
    return {
      title: `No answer from ${address}`,
      detail: "If it sits behind a VPN or firewall, check that you're allowed through."
    }
  }
  if (/self[- ]signed|unable to .*certificate|altnames|certificate has expired/i.test(message)) {
    return {
      title: `I can't verify the certificate of ${target.host}`,
      detail: `${message.split(';')[0]}. If you trust this server, edit the connection to accept its certificate.`
    }
  }
  if (/\bssl\b|\btls\b|certificate|no encryption/i.test(message)) {
    return {
      title: 'The secure connection failed',
      detail: `Check the secure connection setting. ${label} said: ${message}`
    }
  }
  if (/password|access denied|authentication|role ".*" does not exist/i.test(message)) {
    return {
      title: `${label} didn't accept the login`,
      detail: `Check the username and password for ${target.username || 'this connection'}.`
    }
  }
  if (/database .*does not exist|unknown database/i.test(message)) {
    return {
      title: `There is no database called ${target.database}`,
      detail: 'Check the database name in this connection.'
    }
  }
  return { title: "I couldn't connect", detail: message }
}
