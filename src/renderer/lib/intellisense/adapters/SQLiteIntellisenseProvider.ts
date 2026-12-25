import { StandardIntellisenseProvider } from '../StandardIntellisenseProvider'

export class SQLiteIntellisenseProvider extends StandardIntellisenseProvider {
  getDatabaseSpecificKeywords(): string[] {
    return [
      'ATTACH DATABASE',
      'AUTOINCREMENT',
      'DETACH DATABASE',
      'EXPLAIN QUERY PLAN',
      'GLOB',
      'INSERT OR IGNORE',
      'INSERT OR REPLACE',
      'ON CONFLICT',
      'PRAGMA',
      'REINDEX',
      'RETURNING',
      'STRICT',
      'VACUUM',
      'WITHOUT ROWID'
    ]
  }

  getDatabaseSpecificFunctions(): string[] {
    return [
      'CHANGES',
      'DATE',
      'DATETIME',
      'GROUP_CONCAT',
      'HEX',
      'IFNULL',
      'IIF',
      'INSTR',
      'JSON',
      'JSON_ARRAY',
      'JSON_EACH',
      'JSON_EXTRACT',
      'JSON_GROUP_ARRAY',
      'JSON_OBJECT',
      'JULIANDAY',
      'LAST_INSERT_ROWID',
      'LENGTH',
      'LOWER',
      'NULLIF',
      'PRINTF',
      'RANDOM',
      'REPLACE',
      'ROUND',
      'STRFTIME',
      'SUBSTR',
      'TIME',
      'TOTAL',
      'TRIM',
      'TYPEOF',
      'UNIXEPOCH',
      'UPPER'
    ]
  }
}
