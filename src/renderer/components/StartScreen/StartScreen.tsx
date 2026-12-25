import { Button, Heading, Text } from '@radix-ui/themes'
import { useQuietMode } from '../../hooks/useQuietMode'
import { byLastUsed } from '../../lib/lastUsed'
import type { Connection } from '../../types/connection'
import { Biscuit, type BiscuitMood } from '../Biscuit'
import { ConnectionRow, type ConnectionActions, type ConnectionAttempt } from './ConnectionRow'
import './StartScreen.css'

interface StartScreenProps extends ConnectionActions {
  connections: Connection[]
  attempt: ConnectionAttempt | null
  onNew: () => void
}

function moodFor(attempt: ConnectionAttempt | null): BiscuitMood {
  if (attempt?.status === 'running') return 'fetch'
  if (attempt?.status === 'failed') return 'puzzled'
  return attempt?.status === 'worked' ? 'happy' : 'idle'
}

export function StartScreen({ connections, attempt, onNew, ...actions }: StartScreenProps) {
  const { isQuiet } = useQuietMode()

  if (connections.length === 0) {
    return (
      <div className="start-screen start-first">
        {!isQuiet && <Biscuit mood="happy" size={120} />}
        <Heading size="7">
          {isQuiet ? 'Connect to a database' : "Hi, I'm Biscuit. Let's get you connected."}
        </Heading>
        <Text as="p" size="3" color="gray">
          Use a database server, or open a SQLite or DuckDB file. Passwords stay on this computer.
        </Text>
        <Button size="3" onClick={onNew}>
          New connection
        </Button>
      </div>
    )
  }

  return (
    <div className="start-screen">
      <div className="start-greeting">
        <div>
          <Heading size="8">{isQuiet ? 'Connections' : 'Where to today?'}</Heading>
          <Text as="p" size="3" color="gray" mt="2">
            {attempt?.status === 'failed'
              ? `${attempt.connection.name} needs a look.`
              : 'Pick up where you left off.'}
          </Text>
        </div>
        {!isQuiet && <Biscuit mood={moodFor(attempt)} size={132} hasPaws />}
      </div>
      <ul className="connection-list">
        {[...connections].sort(byLastUsed).map((connection) => (
          <ConnectionRow
            key={connection.id}
            connection={connection}
            attempt={attempt?.connection.id === connection.id ? attempt : undefined}
            isBusy={attempt?.status === 'running'}
            {...actions}
          />
        ))}
        <li>
          <button type="button" className="connection-new" onClick={onNew}>
            New connection
          </button>
        </li>
      </ul>
    </div>
  )
}
