import { useState, type KeyboardEvent } from 'react'
import { ArrowUpIcon, GearIcon, StopIcon } from '@radix-ui/react-icons'
import { Flex, IconButton, Select, Switch, Text, Tooltip } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { aiProviderCatalog, findProvider, type AIProvider } from '../../lib/chat/models'

export function Composer() {
  const chat = useChatContext()
  const { provider, model, isWorking } = chat
  const [draft, setDraft] = useState('')
  const label = findProvider(provider)?.label
  const hasTurns = chat.turns.length > 0
  const lockedTitle = hasTurns ? 'Start a new chat to change the model' : undefined

  const handleSend = () => {
    if (isWorking || !draft.trim()) return
    chat.ask(draft.trim())
    setDraft('')
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="chat-footer">
      <div className="chat-composer">
        <textarea
          aria-label="Ask about your data"
          placeholder="Ask about your data"
          rows={2}
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <Flex align="center" gap="1">
          <Flex gap="1" minWidth="0" title={lockedTitle}>
            <Select.Root
              size="1"
              value={provider}
              disabled={hasTurns}
              onValueChange={(value) => chat.setProvider(value as AIProvider)}
            >
              <Select.Trigger variant="ghost" color="gray" aria-label="Provider" />
              <Select.Content>
                {aiProviderCatalog.map((p) => (
                  <Select.Item key={p.id} value={p.id}>
                    {p.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
            <Select.Root size="1" value={model} disabled={hasTurns} onValueChange={chat.setModel}>
              <Select.Trigger variant="ghost" color="gray" aria-label="Model" />
              <Select.Content>
                {findProvider(provider)?.models.map((m) => (
                  <Select.Item key={m.id} value={m.id}>
                    {m.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </Flex>
          <Tooltip content="Change API key">
            <IconButton
              size="1"
              variant="ghost"
              color="gray"
              aria-label="Change API key"
              disabled={isWorking}
              onClick={() => chat.setIsEditingKey(true)}
            >
              <GearIcon />
            </IconButton>
          </Tooltip>
          <span className="chat-composer-gap" />
          {isWorking ? (
            <Tooltip content="Stop">
              <IconButton color="gray" variant="soft" aria-label="Stop" onClick={chat.stop}>
                <StopIcon />
              </IconButton>
            </Tooltip>
          ) : (
            <IconButton aria-label="Send" disabled={!draft.trim()} onClick={handleSend}>
              <ArrowUpIcon />
            </IconButton>
          )}
        </Flex>
      </div>
      <Text as="label" size="1" className="chat-share">
        <Switch
          size="1"
          checked={chat.shareRows}
          disabled={isWorking}
          onCheckedChange={chat.setShareRows}
        />
        {chat.shareRows
          ? `${label} can read rows, and explains your results`
          : `${label} sees table and column names only`}
      </Text>
    </div>
  )
}
