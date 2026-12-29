import { useState } from 'react'
import { Box, Flex, Heading } from '@radix-ui/themes'
import type { Connection } from '../../types/connection'
import { ActiveConnectionLayout } from '../ActiveConnectionLayout'
import { DatabaseConnection } from '../DatabaseConnection/DatabaseConnection'
import { StartScreen, type ConnectionAttempt } from '../StartScreen'
import { ThemeSwitcher } from '../ThemeSwitcher'
import { UpdateCard, VersionMenu } from '../UpdateNotice'
import { Logo } from '../ui'
import './MainPanel.css'

interface MainPanelProps {
  activeConnection: Connection | null
  /** Null until the saved connections have been read. */
  connections: Connection[] | null
  attempt: ConnectionAttempt | null
  onConnect: (connection: Connection) => void
  onTest: (connection: Connection) => void
  onDelete: (connection: Connection) => void
  onConnected: (connection: Connection, isSaved: boolean) => void
  onUpdated: (connection: Connection) => void
  onDisconnect: () => void
}

export function MainPanel({
  activeConnection,
  connections,
  attempt,
  onConnect,
  onTest,
  onDelete,
  onConnected,
  onUpdated,
  onDisconnect
}: MainPanelProps) {
  const [form, setForm] = useState<{ editing: Connection | null } | null>(null)

  if (activeConnection) {
    return (
      <Box className="main-panel">
        <ActiveConnectionLayout
          connectionId={activeConnection.id}
          connectionName={activeConnection.name}
          onDisconnect={onDisconnect}
        />
      </Box>
    )
  }

  const renderContent = () => {
    if (form) {
      return (
        <div className="main-panel-form">
          <DatabaseConnection
            editingConnection={form.editing}
            onConnected={(connection, isSaved) => {
              setForm(null)
              onConnected(connection, isSaved)
            }}
            onUpdated={(connection) => {
              setForm(null)
              onUpdated(connection)
            }}
            onCancel={() => setForm(null)}
          />
        </div>
      )
    }
    if (!connections) return null
    return (
      <StartScreen
        connections={connections}
        attempt={attempt}
        onConnect={onConnect}
        onTest={onTest}
        onDelete={onDelete}
        onEdit={(connection) => setForm({ editing: connection })}
        onNew={() => setForm({ editing: null })}
      />
    )
  }

  return (
    <Box className="main-panel">
      <Flex justify="between" align="center" p="4">
        <Flex align="center" gap="3">
          <Logo size={40} />
          <Heading size="5" weight="bold">
            DataPup
          </Heading>
        </Flex>
        <ThemeSwitcher />
      </Flex>
      <main className="main-panel-start">{renderContent()}</main>
      {!form && (
        <>
          <UpdateCard />
          <VersionMenu />
        </>
      )}
    </Box>
  )
}
