import { useEffect, useRef, useState, type UIEvent } from 'react'
import { Cross2Icon } from '@radix-ui/react-icons'
import { Button, Flex, IconButton, Spinner, Switch, Text } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { Biscuit, type BiscuitMood } from '../Biscuit'
import { ApiKeySetup } from './ApiKeySetup'
import { Composer } from './Composer'
import { Turn } from './Turn'
import './AIAssistant.css'

const QUIET_KEY = 'datapup-quiet-mode'

/** How close to the end the reader has to be for new text to keep scrolling. */
const FOLLOW_DISTANCE = 60

const STARTERS = [
  'What is in this database?',
  'How do the tables connect to each other?',
  'Write a query that shows the newest rows in the biggest table'
]

function useMood(): BiscuitMood {
  const { turns, runs } = useChatContext()
  const last = turns[turns.length - 1]
  if (Object.values(runs).some((run) => run.status === 'running')) return 'fetch'
  if (!last) return 'happy'
  if (last.status === 'working') return 'look'
  if (last.status === 'failed') return 'puzzled'

  const lastRun = Object.keys(runs)
    .filter((blockId) => blockId.startsWith(last.id))
    .map((blockId) => runs[blockId])
    .pop()
  if (lastRun?.status === 'failed') return 'puzzled'
  return lastRun?.status === 'done' ? 'happy' : 'idle'
}

function EmptyChat({ isQuiet }: { isQuiet: boolean }) {
  const { ask } = useChatContext()

  return (
    <div className="chat-empty">
      {!isQuiet && <Biscuit mood="happy" size={96} />}
      <Text as="p" size="5" weight="bold">
        {isQuiet ? 'Ask about your data' : "Hi, I'm Biscuit."}
      </Text>
      <Text as="p" size="2" color="gray" mb="2">
        Ask in plain words. I look up your tables, write the SQL, and you decide when to run it.
      </Text>
      {STARTERS.map((question) => (
        <button key={question} type="button" className="chat-starter" onClick={() => ask(question)}>
          {question}
        </button>
      ))}
    </div>
  )
}

function Conversation() {
  const { turns } = useChatContext()
  const listRef = useRef<HTMLDivElement>(null)
  const isFollowing = useRef(true)

  useEffect(() => {
    isFollowing.current = true
  }, [turns.length])

  useEffect(() => {
    const list = listRef.current
    if (list && isFollowing.current) list.scrollTop = list.scrollHeight
  }, [turns])

  const handleScroll = ({ currentTarget: list }: UIEvent<HTMLDivElement>) => {
    isFollowing.current = list.scrollHeight - list.scrollTop - list.clientHeight < FOLLOW_DISTANCE
  }

  return (
    <div className="chat-list" ref={listRef} onScroll={handleScroll}>
      {turns.map((turn) => (
        <Turn key={turn.id} turn={turn} />
      ))}
    </div>
  )
}

export function AIAssistant({ onClose }: { onClose: () => void }) {
  const { turns, newChat, keyStatus, isEditingKey } = useChatContext()
  const [isQuiet, setIsQuiet] = useState(() => localStorage.getItem(QUIET_KEY) === 'true')
  const mood = useMood()

  const handleQuietChange = (biscuitOn: boolean) => {
    setIsQuiet(!biscuitOn)
    localStorage.setItem(QUIET_KEY, String(!biscuitOn))
  }

  const renderBody = () => {
    if (keyStatus === 'checking') {
      return (
        <Flex className="chat-list" align="center" justify="center">
          <Spinner />
        </Flex>
      )
    }
    if (keyStatus === 'missing' || isEditingKey) return <ApiKeySetup />
    return (
      <>
        {turns.length === 0 ? <EmptyChat isQuiet={isQuiet} /> : <Conversation />}
        <Composer />
      </>
    )
  }

  return (
    <section className="chat" aria-label="Chat">
      <Flex className="chat-header" align="center" gap="2">
        {!isQuiet && turns.length > 0 && <Biscuit mood={mood} size={32} />}
        <Text size="2" weight="bold">
          {isQuiet ? 'Assistant' : 'Biscuit'}
        </Text>
        <Switch
          size="1"
          checked={!isQuiet}
          onCheckedChange={handleQuietChange}
          aria-label="Show Biscuit"
          title={isQuiet ? 'Show Biscuit' : 'Hide Biscuit'}
        />
        <span className="chat-composer-gap" />
        {turns.length > 0 && (
          <Button size="1" variant="soft" color="gray" onClick={newChat}>
            New chat
          </Button>
        )}
        <IconButton
          size="1"
          variant="ghost"
          color="gray"
          aria-label="Hide chat"
          title="Hide chat"
          onClick={onClose}
        >
          <Cross2Icon />
        </IconButton>
      </Flex>
      {renderBody()}
    </section>
  )
}
