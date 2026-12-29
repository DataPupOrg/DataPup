import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUpIcon, Cross2Icon, GearIcon, StopIcon } from '@radix-ui/react-icons'
import { Badge, Flex, IconButton, Select, Switch, Text, Tooltip } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { aiProviderCatalog, findProvider, type AIProvider } from '../../lib/chat/models'
import { shortTableName } from '../../lib/chat/tables'

export function Composer() {
  const chat = useChatContext()
  const { provider, model, isWorking, tables } = chat
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const label = findProvider(provider)?.label

  useEffect(() => {
    if (tables.length > 0) inputRef.current?.focus()
  }, [tables])

  const handleSend = () => {
    if (isWorking || !draft.trim()) return
    chat.send(draft.trim())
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
        {tables.length > 0 && (
          <Flex asChild gap="1" wrap="wrap" mb="2">
            <ul aria-label="Tables in this question">
              {tables.map((table) => (
                <Badge asChild key={`${table.database}.${table.name}`} size="2">
                  <li title={`${table.name} in ${table.database}`}>
                    @{shortTableName(table.name)}
                    <button
                      type="button"
                      className="chat-tag-remove"
                      aria-label={`Remove ${table.name}`}
                      onClick={() => chat.removeTable(table)}
                    >
                      <Cross2Icon width="12" height="12" />
                    </button>
                  </li>
                </Badge>
              ))}
            </ul>
          </Flex>
        )}
        <textarea
          ref={inputRef}
          aria-label="Ask about your data"
          placeholder="Ask about your data"
          rows={2}
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <Flex align="center" gap="1">
          <Flex
            gap="1"
            minWidth="0"
            title={chat.isProviderLocked ? 'Start a new chat to change the provider' : undefined}
          >
            <Select.Root
              size="1"
              value={provider}
              disabled={chat.isProviderLocked}
              onValueChange={(value) => chat.setProvider(value as AIProvider)}
            >
              <Select.Trigger variant="ghost" color="gray" aria-label="Provider" />
              <Select.Content position="popper" side="top" align="start">
                {aiProviderCatalog.map((p) => (
                  <Select.Item key={p.id} value={p.id}>
                    {p.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
            <Select.Root size="1" value={model} onValueChange={chat.setModel}>
              <Select.Trigger
                className="chat-model"
                variant="ghost"
                color="gray"
                aria-label="Model"
                title={findProvider(provider)?.models.find((m) => m.id === model)?.label}
              />
              <Select.Content position="popper" side="top" align="start">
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
