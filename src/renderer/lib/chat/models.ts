export type AIProvider = 'openai' | 'claude' | 'gemini' | 'openrouter'

export type AIProviderCatalog = {
  id: AIProvider
  label: string
  models: AIModelDescriptor[]
}

export interface AIModelDescriptor {
  id: string
  label: string
  contextLength?: number
  notes?: string
  default?: boolean
}

export const aiProviderCatalog: AIProviderCatalog[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    models: [
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', default: true },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' }
    ]
  },
  {
    id: 'claude',
    label: 'Claude',
    models: [
      { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', default: true },
      { id: 'claude-opus-5-6', label: 'Claude Opus 5.6' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' }
    ]
  },
  {
    id: 'gemini',
    label: 'Gemini',
    models: [
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', default: true },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' }
    ]
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    models: [
      {
        id: 'openai/gpt-6-luna',
        label: 'OpenAI: GPT-6 Luna',
        contextLength: 1050000,
        default: true
      },
      {
        id: 'openai/gpt-6.2-sol',
        label: 'OpenAI: GPT-6.2 Sol',
        contextLength: 1050000
      },
      {
        id: 'anthropic/claude-sonnet-5.6',
        label: 'Anthropic: Claude Sonnet 5.6',
        contextLength: 1000000
      },
      {
        id: 'anthropic/claude-opus-5.6',
        label: 'Anthropic: Claude Opus 5.6',
        contextLength: 1000000
      },
      {
        id: 'anthropic/claude-haiku-5.5',
        label: 'Anthropic: Claude Haiku 5.5',
        contextLength: 1000000
      },
      {
        id: 'google/gemini-3.8-flash',
        label: 'Google: Gemini 3.8 Flash',
        contextLength: 1048576
      },
      {
        id: 'meta/muse-ember-1.1',
        label: 'Meta: Muse Ember 1.1',
        contextLength: 1048576
      },
      {
        id: 'mistralai/mistral-5-flash',
        label: 'Mistral: Mistral 5 Flash',
        contextLength: 1048576
      },
      {
        id: 'qwen/qwen4-max',
        label: 'Qwen: Qwen4 Max',
        contextLength: 1000000
      },
      {
        id: 'deepseek/deepseek-v4.1-flash-1214',
        label: 'DeepSeek: DeepSeek V4.1 Flash',
        contextLength: 1048576
      }
    ]
  }
]

export const findProvider = (id: string) => aiProviderCatalog.find((p) => p.id === id)

/** Returns the wanted model if the provider has it, otherwise the provider's default. */
export function resolveModel(providerId: AIProvider, wanted?: string | null): string {
  const models = findProvider(providerId)?.models ?? []
  const match = models.find((m) => m.id === wanted) ?? models.find((m) => m.default)
  return match?.id ?? ''
}
