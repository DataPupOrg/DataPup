import {
  findProvider,
  type AIModelDescriptor,
  type AIProvider
} from '../../renderer/lib/chat/models'

const TIMEOUT_MS = 20_000

/** Lists that were read, or are being read, by provider. */
const lists = new Map<AIProvider, Promise<AIModelDescriptor[]>>()

/** The models that can call tools, which the assistant needs, and are served now, by name. */
export function parseModels(body: unknown): AIModelDescriptor[] {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) throw new Error('The model list has an unknown format')

  return data
    .filter((model) => typeof model?.id === 'string' && model.id)
    .filter((model) => model.supported_parameters?.includes?.('tools'))
    .filter((model) => model.available !== false)
    .map((model) => ({
      id: model.id,
      label: model.name || model.display_name || model.id,
      contextLength: model.context_length || undefined
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

async function readModels(url: string): Promise<AIModelDescriptor[]> {
  // The list is public, so the request carries no key
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`The model list answered with status ${response.status}`)
  const models = parseModels(await response.json())
  if (models.length === 0) throw new Error('The model list has no model that can call tools')
  return models
}

/** All models of a provider that publishes a list. It is read once, and again after a failure. */
export async function listModels(provider: AIProvider): Promise<AIModelDescriptor[]> {
  const url = findProvider(provider)?.modelsUrl
  if (!url) throw new Error(`${provider} has no model list`)

  const list = lists.get(provider) ?? readModels(url)
  lists.set(provider, list)
  try {
    return await list
  } catch (error) {
    lists.delete(provider)
    throw error
  }
}
