import { describe, expect, it } from 'vitest'
import { aiProviderCatalog, findProvider, pickerModels, resolveModel } from './models'

describe('resolveModel', () => {
  it('keeps a model the provider has', () => {
    expect(resolveModel('gemini', 'gemini-4-carbon')).toBe('gemini-4-carbon')
  })

  it('replaces a saved model that was retired', () => {
    expect(resolveModel('gemini', 'gemini-2.0-flash')).toBe('gemini-3.8-flash')
    expect(resolveModel('openai', 'gpt-4o-mini')).toBe('gpt-6-luna')
  })
})

describe('a provider with a model list', () => {
  const live = [
    { id: 'a/new', label: 'New' },
    { id: 'deepseek/deepseek-v4-flash', label: 'DeepSeek V4 Flash' }
  ]

  it('keeps the saved model until the list is read', () => {
    expect(resolveModel('trustedrouter', 'a/new')).toBe('a/new')
    expect(resolveModel('trustedrouter')).toBe('deepseek/deepseek-v4-flash')
  })

  it('replaces a saved model that the list does not have', () => {
    expect(resolveModel('trustedrouter', 'a/new', live)).toBe('a/new')
    expect(resolveModel('trustedrouter', 'a/gone', live)).toBe('deepseek/deepseek-v4-flash')
    expect(resolveModel('trustedrouter', 'a/gone', [live[0]])).toBe('a/new')
  })

  it('offers the whole list, and always the chosen model', () => {
    expect(pickerModels('trustedrouter', 'a/new', live)).toEqual(live)
    expect(pickerModels('trustedrouter', 'a/new').at(-1)).toEqual({ id: 'a/new', label: 'a/new' })
    expect(pickerModels('openai', 'gpt-6-luna')).toBe(findProvider('openai')?.models)
  })
})

it('gives every provider one default model', () => {
  for (const { models } of aiProviderCatalog) {
    expect(models.filter((model) => model.default)).toHaveLength(1)
  }
})
