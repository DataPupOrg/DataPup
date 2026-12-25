import { StandardIntellisenseProvider } from '../StandardIntellisenseProvider'

export class DuckDBIntellisenseProvider extends StandardIntellisenseProvider {
  getDatabaseSpecificKeywords(): string[] {
    return [
      'ANTI JOIN',
      'ASOF JOIN',
      'COPY',
      'CREATE OR REPLACE TABLE',
      'DESCRIBE',
      'EXCLUDE',
      'EXPLAIN ANALYZE',
      'EXPORT DATABASE',
      'GROUP BY ALL',
      'ORDER BY ALL',
      'PIVOT',
      'POSITIONAL JOIN',
      'QUALIFY',
      'RETURNING',
      'SEMI JOIN',
      'SUMMARIZE',
      'UNPIVOT',
      'USING SAMPLE'
    ]
  }

  getDatabaseSpecificFunctions(): string[] {
    return [
      'APPROX_COUNT_DISTINCT',
      'ARG_MAX',
      'ARG_MIN',
      'DATE_DIFF',
      'DATE_PART',
      'DATE_TRUNC',
      'EPOCH',
      'GENERATE_SERIES',
      'LIST',
      'LIST_AGGREGATE',
      'LIST_CONTAINS',
      'MEDIAN',
      'MODE',
      'QUANTILE_CONT',
      'RANGE',
      'READ_CSV',
      'READ_JSON',
      'READ_PARQUET',
      'REGEXP_EXTRACT',
      'REGEXP_MATCHES',
      'REGEXP_REPLACE',
      'STRFTIME',
      'STRING_AGG',
      'STRING_SPLIT',
      'STRPTIME',
      'STRUCT_PACK',
      'TRY_CAST',
      'UNNEST'
    ]
  }
}
