export interface TableRef {
  database: string
  name: string
}

export const isSameTable = (a: TableRef, b: TableRef) =>
  a.database === b.database && a.name === b.name

/** PostgreSQL lists tables with their schema, and nearly all of them are in public. */
export const shortTableName = (name: string) => name.replace(/^public\./, '')

/** What the chat shows and what the model gets when tables are attached to a question. */
export function askAboutTables(question: string, tables: TableRef[]) {
  if (tables.length === 0) return { question, prompt: question }

  const tags = tables.map(({ name }) => `@${shortTableName(name)}`).join(' ')
  const list = tables.map(({ database, name }) => `${name} in ${database}`).join(', ')
  return {
    question: `${tags} ${question}`,
    prompt: `${question}\n\nThe question is about ${tables.length === 1 ? 'this table' : 'these tables'}: ${list}`
  }
}
