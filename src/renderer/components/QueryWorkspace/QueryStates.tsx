import { useEffect, useState } from 'react'
import { Button } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { useSecondsSince } from '../../hooks/useSecondsSince'
import { getDatabaseType } from '../../lib/databaseTypes'
import { plural } from '../../utils/plural'
import { EmptyState } from '../EmptyState'

interface SlowQueryProps {
  connectionId: string
  startedAt: number
  /** Resolves to false when the database did not stop the query. */
  onCancel: () => Promise<boolean>
}

export function SlowQuery({ connectionId, startedAt, onCancel }: SlowQueryProps) {
  const seconds = useSecondsSince(startedAt)
  const [canCancel, setCanCancel] = useState(false)
  const [cancelStatus, setCancelStatus] = useState<'idle' | 'working' | 'failed'>('idle')

  useEffect(() => {
    let current = true
    window.api.database
      .getConnectionInfo(connectionId)
      .then(({ info }) => {
        if (current) setCanCancel(Boolean(info && getDatabaseType(info.type).canCancel))
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [connectionId])

  const handleCancel = async () => {
    setCancelStatus('working')
    if (!(await onCancel())) setCancelStatus('failed')
  }

  return (
    <EmptyState
      mood="fetch"
      title={`Still running, ${plural(seconds, 'second')}`}
      actions={
        canCancel && (
          <Button
            size="2"
            variant="soft"
            loading={cancelStatus === 'working'}
            disabled={cancelStatus === 'working'}
            onClick={handleCancel}
          >
            Cancel query
          </Button>
        )
      }
    >
      {cancelStatus === 'failed'
        ? 'The database did not cancel it. You can try again.'
        : 'You can keep writing in another tab.'}
    </EmptyState>
  )
}

interface CancelledQueryProps {
  sql: string
  executionTime: number
  onRunAgain: () => void
}

export function CancelledQuery({ sql, executionTime, onRunAgain }: CancelledQueryProps) {
  const { ask, showChat, keyStatus, isWorking } = useChatContext()
  const duration = plural(Math.round(executionTime / 1000), 'second')

  const handleAsk = () => {
    showChat()
    if (keyStatus !== 'ready') return
    ask(
      'Why is this query slow?',
      `I cancelled this query after ${duration}. Explain what makes it slow and give me a faster one.\n\n\`\`\`sql\n${sql}\n\`\`\``
    )
  }

  return (
    <EmptyState
      mood="idle"
      title="Query cancelled"
      actions={
        <>
          <Button size="2" variant="soft" disabled={isWorking} onClick={handleAsk}>
            Ask why it is slow
          </Button>
          <Button size="2" variant="soft" color="gray" onClick={onRunAgain}>
            Run again
          </Button>
        </>
      }
    >
      It ran for {duration}.
    </EmptyState>
  )
}
