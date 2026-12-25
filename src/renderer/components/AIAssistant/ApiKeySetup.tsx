import { useState, type FormEvent } from 'react'
import { Button, Flex, Select, Text, TextField } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { aiProviderCatalog, findProvider, type AIProvider } from '../../lib/chat/models'

export function ApiKeySetup() {
  const { provider, setProvider, isProviderLocked, saveApiKey, keyStatus, setIsEditingKey } =
    useChatContext()
  const [key, setKey] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const label = findProvider(provider)?.label

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!key.trim() || isSaving) return
    setIsSaving(true)
    setHasFailed(false)
    const saved = await saveApiKey(key.trim())
    setIsSaving(false)
    setHasFailed(!saved)
  }

  return (
    <form className="chat-setup" onSubmit={handleSubmit}>
      <Text as="p" size="4" weight="bold">
        Connect an AI provider
      </Text>
      <Text as="p" size="2" color="gray">
        Your key is saved on this computer and only sent to the provider you choose.
      </Text>
      <Flex direction="column" gap="1">
        <Text as="label" size="2" weight="medium" htmlFor="chat-provider">
          Provider
        </Text>
        <Select.Root
          value={provider}
          onValueChange={(value) => setProvider(value as AIProvider)}
          disabled={isSaving || isProviderLocked}
        >
          <Select.Trigger id="chat-provider" />
          <Select.Content>
            {aiProviderCatalog.map((p) => (
              <Select.Item key={p.id} value={p.id}>
                {p.label}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>
      </Flex>
      <Flex direction="column" gap="1">
        <Text as="label" size="2" weight="medium" htmlFor="chat-api-key">
          {label} API key
        </Text>
        <TextField.Root
          id="chat-api-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          disabled={isSaving}
        />
        {hasFailed && (
          <Text as="p" size="2" color="red" role="alert">
            The key could not be saved. Try again.
          </Text>
        )}
      </Flex>
      <Flex gap="2">
        <Button type="submit" loading={isSaving} disabled={!key.trim() || isSaving}>
          Save key
        </Button>
        {keyStatus === 'ready' && (
          <Button
            type="button"
            variant="soft"
            color="gray"
            disabled={isSaving}
            onClick={() => setIsEditingKey(false)}
          >
            Cancel
          </Button>
        )}
      </Flex>
    </form>
  )
}
