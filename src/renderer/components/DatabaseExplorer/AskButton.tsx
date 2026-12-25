import { Button } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import type { TableRef } from '../../lib/chat/tables'

/** Adds a table to the next question in the chat. */
export function AskButton({ database, name }: TableRef) {
  const { addTable } = useChatContext()

  return (
    <Button
      size="1"
      variant="ghost"
      className="object-ask"
      aria-label={`Ask about ${name}`}
      onClick={() => addTable({ database, name })}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      Ask
    </Button>
  )
}
