import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const model = (id: string, name: string, parameters = ['tools', 'temperature']) => ({
  id,
  name,
  context_length: 1000,
  supported_parameters: parameters
})

const fetchMock = vi.fn()
let listModels: typeof import('./modelList').listModels

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  ;({ listModels } = await import('./modelList'))
})

afterEach(() => vi.unstubAllGlobals())

const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(Response.json({ data }))

describe('listModels', () => {
  it('lists every model that can call tools, by name', async () => {
    answer([
      model('z/two', 'Two'),
      model('z/plain', 'No tools', ['temperature']),
      model('z/one', 'One'),
      { id: 'z/bare' }
    ])
    expect(await listModels('trustedrouter')).toEqual([
      { id: 'z/one', label: 'One', contextLength: 1000 },
      { id: 'z/two', label: 'Two', contextLength: 1000 }
    ])
  })

  it('has no limit on the number of models', async () => {
    answer(Array.from({ length: 1500 }, (_, i) => model(`z/${i}`, `Model ${i}`)))
    expect(await listModels('trustedrouter')).toHaveLength(1500)
  })

  it('reads the public list once and without a key', async () => {
    answer([model('z/one', 'One')])
    await Promise.all([listModels('trustedrouter'), listModels('trustedrouter')])
    await listModels('trustedrouter')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.trustedrouter.com/v1/models?output_modalities=text')
    expect(options).not.toHaveProperty('headers')
  })

  it('tries again after a failure', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Busy', { status: 503 }))
    await expect(listModels('trustedrouter')).rejects.toThrow('503')
    answer([])
    await expect(listModels('trustedrouter')).rejects.toThrow('no model')
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'moved' }))
    await expect(listModels('trustedrouter')).rejects.toThrow('unknown format')
    answer([model('z/one', 'One')])
    expect(await listModels('trustedrouter')).toHaveLength(1)
  })

  it('reads MartLLM display names and leaves out models it cannot serve now', async () => {
    answer([
      { id: 'm/two', display_name: 'Two', context_length: 1000, supported_parameters: ['tools'] },
      { id: 'm/off', display_name: 'Off', available: false, supported_parameters: ['tools'] },
      { id: 'm/one', display_name: 'One', available: true, supported_parameters: ['tools'] }
    ])
    expect(await listModels('martllm')).toEqual([
      { id: 'm/one', label: 'One', contextLength: undefined },
      { id: 'm/two', label: 'Two', contextLength: 1000 }
    ])
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.martllm.com/v1/models')
  })

  it('has no list for a provider with fixed models', async () => {
    await expect(listModels('openrouter')).rejects.toThrow('openrouter has no model list')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
