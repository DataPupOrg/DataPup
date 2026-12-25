import { useState } from 'react'
import {
  AlertDialog,
  Badge,
  Button,
  ContextMenu,
  DropdownMenu,
  Flex,
  IconButton,
  Text
} from '@radix-ui/themes'
import { DotsVerticalIcon } from '@radix-ui/react-icons'
import type { ConnectionProblem } from '../../lib/connectionProblem'
import { getDatabaseType } from '../../lib/databaseTypes'
import { describeLastUsed } from '../../lib/lastUsed'
import type { Connection } from '../../types/connection'
import { Ball } from '../Biscuit'
import { ProblemCallout } from './ProblemCallout'

export interface ConnectionAttempt {
  /** The connection as it was opened, so that trying again keeps read-only mode. */
  connection: Connection
  action: 'connect' | 'test'
  status: 'running' | 'worked' | 'failed'
  problem?: ConnectionProblem
}

export interface ConnectionActions {
  onConnect: (connection: Connection) => void
  onTest: (connection: Connection) => void
  onEdit: (connection: Connection) => void
  onDelete: (connection: Connection) => void
}

interface ConnectionRowProps extends ConnectionActions {
  connection: Connection
  attempt?: ConnectionAttempt
  isBusy: boolean
}

function describeAddress({ type, host, port, database }: Connection): string {
  const { label, fileExtensions } = getDatabaseType(type)
  if (fileExtensions) return `${label}, ${database}`
  return [label, database, `${host}:${port}`].filter(Boolean).join(', ')
}

function Status({ connection, attempt }: Pick<ConnectionRowProps, 'connection' | 'attempt'>) {
  if (attempt?.status === 'running') {
    return (
      <Flex align="center" gap="2" role="status">
        <Ball />
        {attempt.action === 'test' ? 'Testing' : 'Connecting'}
      </Flex>
    )
  }
  if (attempt?.status === 'worked' && attempt.action === 'test') {
    return (
      <Text color="green" role="status">
        Connection works
      </Text>
    )
  }
  return <>{describeLastUsed(connection)}</>
}

export function ConnectionRow({
  connection,
  attempt,
  isBusy,
  onConnect,
  onTest,
  onEdit,
  onDelete
}: ConnectionRowProps) {
  const [isDeleting, setIsDeleting] = useState(false)
  const { color } = getDatabaseType(connection.type)

  const actions = [
    { label: 'Connect', run: () => onConnect(connection) },
    {
      label: 'Connect read-only',
      run: () => onConnect({ ...connection, readonly: true })
    },
    { label: 'Test connection', run: () => onTest(connection) },
    { label: 'Edit', run: () => onEdit(connection) }
  ]

  const renderItems = (Menu: typeof DropdownMenu | typeof ContextMenu) => (
    <>
      {actions.map(({ label, run }) => (
        <Menu.Item key={label} disabled={isBusy} onSelect={run}>
          {label}
        </Menu.Item>
      ))}
      <Menu.Separator />
      <Menu.Item color="red" disabled={isBusy} onSelect={() => setIsDeleting(true)}>
        Remove
      </Menu.Item>
    </>
  )

  return (
    <li className="connection-row">
      <ContextMenu.Root>
        <ContextMenu.Trigger>
          <div className="connection-line">
            <button
              type="button"
              className="connection-open"
              disabled={isBusy}
              onClick={() => onConnect(connection)}
            >
              <span className="connection-dot" style={{ background: `var(--${color}-9)` }} />
              <span className="connection-text">
                <Text size="3" weight="medium" truncate>
                  {connection.name}
                </Text>
                <Text size="2" color="gray" truncate title={describeAddress(connection)}>
                  {describeAddress(connection)}
                </Text>
              </span>
              {connection.readonly && <Badge color="amber">Read-only</Badge>}
              <Text size="2" color="gray" as="span">
                <Status connection={connection} attempt={attempt} />
              </Text>
            </button>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <IconButton
                  variant="ghost"
                  color="gray"
                  aria-label={`More actions for ${connection.name}`}
                >
                  <DotsVerticalIcon />
                </IconButton>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="end">{renderItems(DropdownMenu)}</DropdownMenu.Content>
            </DropdownMenu.Root>
          </div>
        </ContextMenu.Trigger>
        <ContextMenu.Content>{renderItems(ContextMenu)}</ContextMenu.Content>
      </ContextMenu.Root>

      {attempt?.problem && (
        <ProblemCallout problem={attempt.problem}>
          <Button
            size="1"
            onClick={() =>
              attempt.action === 'test' ? onTest(attempt.connection) : onConnect(attempt.connection)
            }
          >
            Try again
          </Button>
          <Button size="1" variant="soft" onClick={() => onEdit(connection)}>
            Edit connection
          </Button>
        </ProblemCallout>
      )}

      <AlertDialog.Root open={isDeleting} onOpenChange={setIsDeleting}>
        <AlertDialog.Content maxWidth="420px">
          <AlertDialog.Title>Remove {connection.name}?</AlertDialog.Title>
          <AlertDialog.Description size="2">
            This removes the saved connection from this computer. The database itself is not
            touched.
          </AlertDialog.Description>
          <Flex gap="3" mt="4" justify="end">
            <AlertDialog.Cancel>
              <Button variant="soft" color="gray">
                Keep it
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action>
              <Button color="red" onClick={() => onDelete(connection)}>
                Remove
              </Button>
            </AlertDialog.Action>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </li>
  )
}
