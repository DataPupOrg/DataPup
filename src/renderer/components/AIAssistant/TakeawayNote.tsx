import { Button, Flex, Text } from '@radix-ui/themes'
import { useChatContext, type Takeaway } from '../../contexts/ChatContext'
import { describeError } from '../../lib/chat/describe'
import { findProvider } from '../../lib/chat/models'
import { Ball } from '../Biscuit'

/** What a query result shows, with questions to ask next. */
export function TakeawayNote({ takeaway }: { takeaway: Takeaway }) {
  const { ask, isWorking, provider } = useChatContext()

  if (takeaway.status === 'working') {
    return (
      <Flex align="center" gap="2" className="chat-takeaway">
        <Ball />
        <Text size="2" color="gray" role="status">
          Reading the result
        </Text>
      </Flex>
    )
  }

  if (takeaway.status === 'failed') {
    const label = findProvider(provider)?.label ?? 'The provider'
    return (
      <Text as="p" size="2" color="gray" className="chat-takeaway">
        I couldn&apos;t read this result. {describeError(takeaway.error ?? '', label).title}.
      </Text>
    )
  }

  return (
    <div className="chat-takeaway">
      <Text as="p" size="2">
        {takeaway.text}
      </Text>
      {takeaway.followUps?.map((question) => (
        <Button
          key={question}
          size="1"
          variant="soft"
          disabled={isWorking}
          onClick={() => ask(question)}
        >
          {question}
        </Button>
      ))}
    </div>
  )
}
