import type { Connection } from '../types/connection'

const HOUR = 60 * 60 * 1000

const lastUsed = ({ lastUsed, createdAt }: Connection) => new Date(lastUsed || createdAt).getTime()

export function byLastUsed(a: Connection, b: Connection): number {
  return lastUsed(b) - lastUsed(a)
}

export function describeLastUsed(connection: Connection, now = Date.now()): string {
  const hours = Math.floor((now - lastUsed(connection)) / HOUR)
  if (hours < 1) return 'Just now'
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
