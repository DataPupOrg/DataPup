import { z } from 'zod'
import type { AITools } from '.'

export interface ChatTool {
  name: string
  description: string
  schema: z.ZodObject
  run: (args: any) => Promise<{ success: boolean }>
}

const MAX_SAMPLE_ROWS = 10

const database = z.string().optional().describe('Database name. Leave out for the current database')
const table = z.string().describe('Table name')
const pattern = z.string().describe('Part of the name')

/** Without row sharing there is no tool that returns rows. */
export function createChatTools(tools: AITools, shareRows: boolean): ChatTool[] {
  const chatTools: ChatTool[] = [
    {
      name: 'listDatabases',
      description: 'List the databases',
      schema: z.object({}),
      run: () => tools.listDatabases()
    },
    {
      name: 'listTables',
      description: 'List the tables of a database',
      schema: z.object({ database }),
      run: (args) => tools.listTables(args.database)
    },
    {
      name: 'getTableSchema',
      description:
        'Get column defaults and nullability of a table, or its columns when you have not been told them',
      schema: z.object({ table, database }),
      run: (args) => tools.getTableSchema(args.table, args.database)
    },
    {
      name: 'searchTables',
      description: 'Find tables by part of their name',
      schema: z.object({ pattern, database }),
      run: (args) => tools.searchTables(args.pattern, args.database)
    },
    {
      name: 'searchColumns',
      description: 'Find columns by part of their name, in every table of a database',
      schema: z.object({ pattern, database }),
      run: (args) => tools.searchColumns(args.pattern, args.database)
    },
    {
      name: 'analyzeQueryPerformance',
      description:
        'Get the execution plan of a query, to explain why it is slow. May run a SELECT to measure it',
      schema: z.object({ sql: z.string().describe('One query') }),
      run: (args) => tools.analyzeQueryPerformance(args.sql)
    }
  ]
  if (!shareRows) return chatTools

  return [
    ...chatTools,
    {
      name: 'getSampleRows',
      description: 'Get a few rows of a table, to see what its values look like',
      schema: z.object({
        table,
        database,
        limit: z.number().optional().describe(`Number of rows, at most ${MAX_SAMPLE_ROWS}`)
      }),
      run: ({ table, database, limit = 5 }) => {
        const rows = Math.min(Math.max(Math.trunc(limit), 1), MAX_SAMPLE_ROWS)
        return tools.getSampleRows(table, rows, database)
      }
    }
  ]
}
