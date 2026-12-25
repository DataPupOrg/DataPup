const MAX_VALUE_LENGTH = 200

function shorten(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'string' && value.length > MAX_VALUE_LENGTH) {
    return `${value.slice(0, MAX_VALUE_LENGTH)}...`
  }
  return value
}

/** JSON for the model, with long values shortened and the whole cut at `maxLength`. */
export function toCompactJson(value: unknown, maxLength: number): string {
  const json = JSON.stringify(value, shorten)
  return json.length > maxLength ? `${json.slice(0, maxLength)}... (cut, too long)` : json
}
