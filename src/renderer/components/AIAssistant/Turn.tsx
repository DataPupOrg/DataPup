import { useEffect, useState } from 'react'
import { CheckIcon, ChevronDownIcon, Cross2Icon } from '@radix-ui/react-icons'
import { Button, Callout, Flex, Spinner, Text } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { describeActivity, describeError, describeStep } from '../../lib/chat/describe'
import { findProvider } from '../../lib/chat/models'
import type { ChatTurn, ToolStep } from '../../lib/chat/turns'
import { Ball } from '../Biscuit'
import { Answer } from './Answer'

/** Seconds are only worth showing once the wait is noticeable. */
const SHOW_SECONDS_AFTER = 5

function Activity({ turn }: { turn: ChatTurn }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const seconds = Math.floor((now - turn.startedAt) / 1000)

  return (
    <Flex align="center" gap="2" className="chat-activity">
      <Ball />
      <Text size="2" color="gray" role="status">
        {describeActivity(turn)}
      </Text>
      {seconds >= SHOW_SECONDS_AFTER && (
        <Text size="1" color="gray">
          {seconds}s
        </Text>
      )}
    </Flex>
  )
}

function StepIcon({ status }: { status: ToolStep['status'] }) {
  if (status === 'running') return <Spinner size="1" />
  return status === 'done' ? (
    <CheckIcon color="var(--green-11)" />
  ) : (
    <Cross2Icon color="var(--red-11)" />
  )
}

function Steps({ steps, isWorking }: { steps: ToolStep[]; isWorking: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  if (steps.length === 0) return null

  const list = (
    <ol className="chat-steps">
      {steps.map((step) => (
        <li key={step.callId}>
          <StepIcon status={step.status} />
          <span>
            {describeStep(step)}
            {step.status === 'failed' && ' (failed)'}
          </span>
        </li>
      ))}
    </ol>
  )
  if (isWorking) return list

  return (
    <div>
      <button
        type="button"
        className="chat-steps-toggle"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        Checked {steps.length} {steps.length === 1 ? 'thing' : 'things'} first
        <ChevronDownIcon />
      </button>
      {isOpen && list}
    </div>
  )
}

function TurnError({ turn }: { turn: ChatTurn }) {
  const { provider, retry, setIsEditingKey, isWorking } = useChatContext()
  const { title, detail, needsKey } = describeError(
    turn.error ?? '',
    findProvider(provider)?.label ?? 'The provider'
  )

  return (
    <Callout.Root color="red" size="1" role="alert">
      <Text size="2" weight="bold">
        {title}
      </Text>
      <Text size="2" className="chat-error-detail">
        {detail}
      </Text>
      <Flex gap="2">
        {needsKey && (
          <Button size="1" onClick={() => setIsEditingKey(true)}>
            Change key
          </Button>
        )}
        <Button size="1" variant="soft" disabled={isWorking} onClick={() => retry(turn)}>
          Try again
        </Button>
      </Flex>
    </Callout.Root>
  )
}

export function Turn({ turn }: { turn: ChatTurn }) {
  const { retry, isWorking } = useChatContext()

  return (
    <article className="chat-turn">
      <div className="chat-question">{turn.question}</div>
      <Steps steps={turn.steps} isWorking={turn.status === 'working'} />
      {turn.text && <Answer turn={turn} />}
      {turn.status === 'working' && <Activity turn={turn} />}
      {turn.status === 'failed' && <TurnError turn={turn} />}
      {turn.status === 'stopped' && (
        <Flex align="center" gap="3">
          <Text size="2" color="gray">
            Stopped
          </Text>
          <Button size="1" variant="ghost" disabled={isWorking} onClick={() => retry(turn)}>
            Ask again
          </Button>
        </Flex>
      )}
      {turn.status === 'done' && !turn.text && (
        <Text size="2" color="gray">
          The model sent an empty answer. Try asking in a different way.
        </Text>
      )}
    </article>
  )
}
