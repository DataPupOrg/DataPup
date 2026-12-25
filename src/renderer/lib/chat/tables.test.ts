import { describe, expect, it } from 'vitest'
import { askAboutTables } from './tables'

describe('askAboutTables', () => {
  it('leaves a question without tables alone', () => {
    expect(askAboutTables('Why?', [])).toEqual({ question: 'Why?', prompt: 'Why?' })
  })

  it('shows short tags and gives the model full names', () => {
    const tables = [
      { database: 'shop', name: 'public.orders' },
      { database: 'shop', name: 'sales.refunds' }
    ]
    expect(askAboutTables('Which are late?', tables)).toEqual({
      question: '@orders @sales.refunds Which are late?',
      prompt:
        'Which are late?\n\nThe question is about these tables: public.orders in shop, sales.refunds in shop'
    })
  })
})
