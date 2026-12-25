import { useState, useEffect } from 'react'
import { MainPanel } from './components/Layout/MainPanel'
import { PageTransition } from './components/PageTransition'
import type { ConnectionAttempt } from './components/StartScreen'
import { describeConnectionProblem } from './lib/connectionProblem'
import { byLastUsed } from './lib/lastUsed'
import type { Connection } from './types/connection'
import './App.css'

const now = () => new Date().toISOString()

function App() {
  const [activeConnection, setActiveConnection] = useState<Connection | null>(null)
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [attempt, setAttempt] = useState<ConnectionAttempt | null>(null)

  const loadConnections = async () => {
    try {
      const result = await window.api.connections.getAll()
      const saved: Connection[] = result.success ? result.connections : []

      // When several connections share a name, show the one used last
      setConnections(
        [...saved]
          .sort(byLastUsed)
          .filter(
            (connection, index, all) =>
              all.findIndex(({ name }) => name === connection.name) === index
          )
      )
    } catch (error) {
      console.error('Error loading saved connections:', error)
      setConnections([])
    }
  }

  useEffect(() => {
    void loadConnections()
  }, [])

  const updateSaved = (id: string, changes: Partial<Connection>) =>
    setConnections(
      (prev) => prev?.map((saved) => (saved.id === id ? { ...saved, ...changes } : saved)) ?? null
    )

  /** Runs an action with the saved details, and keeps the outcome for the start screen. */
  const tryConnection = async (
    connection: Connection,
    action: ConnectionAttempt['action'],
    run: (config: any) => Promise<{ success: boolean; message: string; error?: string }>
  ) => {
    setAttempt({ connection, action, status: 'running' })
    try {
      const { connection: saved } = await window.api.connections.getById(connection.id)
      if (!saved) throw new Error('The saved details are missing. Edit the connection to add them.')

      const result = await run({
        ...saved,
        readonly: connection.readonly || saved.readonly
      })
      if (!result.success) throw new Error(result.error || result.message)
      setAttempt(action === 'test' ? { connection, action, status: 'worked' } : null)
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown error'
      const problem = describeConnectionProblem(reason, connection)
      setAttempt({ connection, action, status: 'failed', problem })
    }
  }

  const handleTest = (connection: Connection) =>
    tryConnection(connection, 'test', (config) => window.api.database.testConnection(config))

  const handleConnect = (connection: Connection) =>
    tryConnection(connection, 'connect', async (config) => {
      const result = await window.api.database.connect({ ...config, saveConnection: false })
      if (result.success) {
        setActiveConnection({ ...connection, id: result.connectionId || connection.id })
        updateSaved(connection.id, { lastUsed: now() })
        await window.api.connections.updateLastUsed(connection.id)
      }
      return result
    })

  const handleDelete = async (connection: Connection) => {
    const result = await window.api.connections.delete(connection.id)
    if (result.success) {
      setAttempt(null)
      await loadConnections()
    } else {
      setAttempt({
        connection,
        action: 'connect',
        status: 'failed',
        problem: { title: "I couldn't remove this connection", detail: 'Try removing it again.' }
      })
    }
  }

  const handleConnected = (connection: Connection, isSaved: boolean) => {
    if (isSaved) setConnections((prev) => [...(prev ?? []), connection])
    setAttempt(null)
    setActiveConnection(connection)
  }

  const handleUpdated = (connection: Connection) => {
    updateSaved(connection.id, connection)
    setAttempt(null)
  }

  const handleDisconnect = async () => {
    if (!activeConnection) return
    try {
      await window.api.database.disconnect(activeConnection.id)
    } catch (error) {
      console.error('Error disconnecting:', error)
    }
    setActiveConnection(null)
  }

  return (
    <div className="app-container">
      <PageTransition transitionKey={activeConnection ? 'active-connection' : 'no-connection'}>
        <MainPanel
          activeConnection={activeConnection}
          connections={connections}
          attempt={attempt}
          onConnect={handleConnect}
          onTest={handleTest}
          onDelete={handleDelete}
          onConnected={handleConnected}
          onUpdated={handleUpdated}
          onDisconnect={handleDisconnect}
        />
      </PageTransition>
    </div>
  )
}

export default App
