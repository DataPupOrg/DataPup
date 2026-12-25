export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  // Node reports a refused "localhost" as one error per address, with no message of its own
  if (!error.message && error instanceof AggregateError) {
    return error.errors.map(errorMessage).join('; ')
  }
  return error.message
}
