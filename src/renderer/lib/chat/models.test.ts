import { describe, expect, it } from 'vitest'
import { aiProviderCatalog, resolveModel } from './models'

describe('resolveModel', () => {
  it('keeps a model the provider has', () => {
    expect(resolveModel('gemini', 'gemini-4-carbon')).toBe('gemini-4-carbon')
  })

  it('replaces a saved model that was retired', () => {
    expect(resolveModel('gemini', 'gemini-2.0-flash')).toBe('gemini-3.8-flash')
    expect(resolveModel('openai', 'gpt-4o-mini')).toBe('gpt-6-luna')
  })
})

it('gives every provider one default model', () => {
  for (const { models } of aiProviderCatalog) {
    expect(models.filter((model) => model.default)).toHaveLength(1)
  }
})
