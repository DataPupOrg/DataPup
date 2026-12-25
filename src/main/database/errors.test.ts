import { expect, it } from 'vitest'
import { errorMessage } from './errors'

it('reads the message of an error', () => {
  expect(errorMessage(new Error('nope'))).toBe('nope')
  expect(errorMessage('nope')).toBe('nope')
})

it('reads the causes when the error itself says nothing', () => {
  const causes = [new Error('connect ECONNREFUSED ::1:5432'), new Error('ECONNREFUSED 127.0.0.1')]
  expect(errorMessage(new AggregateError(causes))).toBe(
    'connect ECONNREFUSED ::1:5432; ECONNREFUSED 127.0.0.1'
  )
})
