const SQL_BLOCK = /```sql[^\S\n]*\n([\s\S]*?)```/gi
const READ = /^(\s|--.*(\n|$)|\/\*[\s\S]*?\*\/)*(SELECT|WITH)\b/i

/**
 * Checks the queries in an answer. Returns what to tell the model about the first one the
 * database rejects, or undefined when there is nothing to fix.
 */
export async function reviewQueries(
  answer: string,
  findError: (sql: string) => Promise<string | undefined>
): Promise<string | undefined> {
  for (const [, sql] of answer.matchAll(SQL_BLOCK)) {
    // Later queries may need what this one creates or changes
    if (!READ.test(sql)) return undefined

    const error = await findError(sql)
    if (error) {
      return `The database rejects this query:\n\n${sql.trim()}\n\nError: ${error}\n\nSend your whole answer again with a corrected query. Write it as your first answer, without an apology or a word about the correction, because the person has not seen the rejected one. If the query itself is fine, send the same answer.`
    }
  }
  return undefined
}
