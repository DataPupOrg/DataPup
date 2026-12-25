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
      { id: 'gpt-4o-mini', label: 'GPT-4o mini', default: true },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'o4-mini', label: 'o4-mini (reasoning)' }
    ]
  },
  {
    id: 'claude',
    label: 'Claude',
    models: [
      { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', default: true },
      { id: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' }
    ]
  },
  {
    id: 'gemini',
    label: 'Gemini',
    models: [
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', default: true },
      { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' }
    ]
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    models: [
      {
        id: 'openai/gpt-4o',
        label: 'OpenAI: GPT-4o',
        contextLength: 128000,
        default: true
      },
      {
        id: 'openai/gpt-4o-mini',
        label: 'OpenAI: GPT-4o-mini',
        contextLength: 128000
      },
      {
        id: 'openai/gpt-3.5-turbo',
        label: 'OpenAI: GPT-3.5 Turbo',
        contextLength: 16385
      },
      {
        id: 'openai/o1-mini',
        label: 'OpenAI: o1-mini',
        contextLength: 128000
      },
      {
        id: 'openai/o3-mini',
        label: 'OpenAI: o3 Mini',
        contextLength: 200000
      },
      {
        id: 'anthropic/claude-3.5-sonnet',
        label: 'Anthropic: Claude 3.5 Sonnet',
        contextLength: 200000
      },
      {
        id: 'anthropic/claude-3-haiku',
        label: 'Anthropic: Claude 3 Haiku',
        contextLength: 200000
      },
      {
        id: 'anthropic/claude-opus-4',
        label: 'Anthropic: Claude Opus 4',
        contextLength: 200000
      },
      {
        id: 'anthropic/claude-sonnet-4',
        label: 'Anthropic: Claude Sonnet 4',
        contextLength: 1000000
      },
      {
        id: 'google/gemini-2.5-flash',
        label: 'Google: Gemini 2.5 Flash',
        contextLength: 1048576
      },
      {
        id: 'google/gemini-2.5-pro',
        label: 'Google: Gemini 2.5 Pro',
        contextLength: 1048576
      },
      {
        id: 'google/gemini-pro-1.5',
        label: 'Google: Gemini 1.5 Pro',
        contextLength: 2000000
      },
      {
        id: 'meta-llama/llama-3.1-405b-instruct',
        label: 'Meta: Llama 3.1 405B Instruct',
        contextLength: 32768
      },
      {
        id: 'meta-llama/llama-3.1-70b-instruct',
        label: 'Meta: Llama 3.1 70B Instruct',
        contextLength: 131072
      },
      {
        id: 'meta-llama/llama-3.1-8b-instruct',
        label: 'Meta: Llama 3.1 8B Instruct',
        contextLength: 131072
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct',
        label: 'Meta: Llama 3.3 70B Instruct',
        contextLength: 131072
      },
      {
        id: 'mistralai/mistral-large-2411',
        label: 'Mistral Large 2411',
        contextLength: 131072
      },
      {
        id: 'mistralai/mistral-medium-3',
        label: 'Mistral: Mistral Medium 3',
        contextLength: 131072
      },
      {
        id: 'mistralai/mistral-nemo',
        label: 'Mistral: Mistral Nemo',
        contextLength: 131072
      },
      {
        id: 'mistralai/mistral-7b-instruct',
        label: 'Mistral: Mistral 7B Instruct',
        contextLength: 32768
      },
      {
        id: 'qwen/qwen2.5-72b-instruct',
        label: 'Qwen2.5 72B Instruct',
        contextLength: 32768
      },
      {
        id: 'qwen/qwen3-max',
        label: 'Qwen: Qwen3 Max',
        contextLength: 256000
      },
      {
        id: 'qwen/qwq-32b',
        label: 'Qwen: QwQ 32B',
        contextLength: 32768
      },
      {
        id: 'qwen/qwen-plus',
        label: 'Qwen: Qwen-Plus',
        contextLength: 131072
      },
      {
        id: 'deepseek/deepseek-chat-v3.1',
        label: 'DeepSeek: DeepSeek V3.1',
        contextLength: 163840
      },
      {
        id: 'deepseek/deepseek-r1',
        label: 'DeepSeek: R1',
        contextLength: 163840
      },
      {
        id: 'mistralai/codestral-2501',
        label: 'Mistral: Codestral 2501',
        contextLength: 262144
      },
      {
        id: 'qwen/qwen-2.5-coder-32b-instruct',
        label: 'Qwen2.5 Coder 32B Instruct',
        contextLength: 32768
      },
      {
        id: 'cohere/command-r-plus',
        label: 'Cohere: Command R+',
        contextLength: 128000
      },
      {
        id: 'cohere/command-r',
        label: 'Cohere: Command R',
        contextLength: 128000
      },
      {
        id: 'nousresearch/hermes-3-llama-3.1-70b',
        label: 'Nous: Hermes 3 70B Instruct',
        contextLength: 131072
      },
      {
        id: 'microsoft/phi-3-mini-128k-instruct',
        label: 'Microsoft: Phi-3 Mini 128K Instruct',
        contextLength: 128000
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
