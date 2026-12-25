import { useState, useEffect, type FormEvent } from 'react'
import { Button, Checkbox, TextField } from '@radix-ui/themes'
import { Label, Flex, Select, Text, Card } from '../ui'
import { getDatabaseType } from '../../lib/databaseTypes'
import { describeConnectionProblem, type ConnectionProblem } from '../../lib/connectionProblem'
import type { Connection } from '../../types/connection'
import { ProblemCallout } from '../StartScreen'
import { ConnectionFields } from './ConnectionFields'
import './DatabaseConnection.css'

interface DatabaseConnectionProps {
  editingConnection: Connection | null
  onConnected: (connection: Connection, isSaved: boolean) => void
  onUpdated: (connection: Connection) => void
  onCancel: () => void
}

export function DatabaseConnection({
  editingConnection,
  onConnected,
  onUpdated,
  onCancel
}: DatabaseConnectionProps) {
  const [dbType, setDbType] = useState('clickhouse')
  const [saveConnection, setSaveConnection] = useState(true)
  const [isConnecting, setIsConnecting] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [hasTested, setHasTested] = useState(false)
  const [problem, setProblem] = useState<ConnectionProblem | null>(null)
  const [hasKeychain, setHasKeychain] = useState(true)
  const [supportedTypes, setSupportedTypes] = useState<string[]>(['clickhouse'])
  const [connectionData, setConnectionData] = useState({
    label: '',
    ...getDatabaseType('clickhouse').defaults,
    password: '',
    secure: false,
    allowSelfSigned: false,
    readonly: false
  })

  // Populate form with existing connection data when editing
  useEffect(() => {
    if (editingConnection) {
      setDbType(editingConnection.type || 'clickhouse')
      setConnectionData({
        label: editingConnection.name || '',
        host: editingConnection.host || '',
        port: editingConnection.port ? String(editingConnection.port) : '',
        database: editingConnection.database || '',
        username: editingConnection.username || '',
        password: '', // Don't populate password for security
        secure: editingConnection.secure || false,
        allowSelfSigned: editingConnection.allowSelfSigned || false,
        readonly: editingConnection.readonly || false
      })
      setSaveConnection(true)
    }
  }, [editingConnection])

  // Load supported database types on component mount
  useEffect(() => {
    const loadSupportedTypes = async () => {
      try {
        const result = await window.api.database.getSupportedTypes()
        if (result.success) {
          setSupportedTypes(result.types)
        }
      } catch (error) {
        console.error('Error loading supported database types:', error)
      }
    }
    loadSupportedTypes()
    window.api.secureStorage.hasKeychain().then(setHasKeychain).catch(console.error)
  }, [])

  const port = parseInt(connectionData.port) || 0
  const isBusy = isConnecting || isTesting

  const clearResult = () => {
    setHasTested(false)
    setProblem(null)
  }

  const showFailure = (reason: string) =>
    setProblem(describeConnectionProblem(reason, { type: dbType, ...connectionData, port }))

  const handleTestConnection = async () => {
    clearResult()
    setIsTesting(true)
    try {
      const result = await window.api.database.testConnection({
        type: dbType,
        ...connectionData,
        port,
        savedId: editingConnection?.id
      })
      if (result.success) setHasTested(true)
      else showFailure(result.error || result.message)
    } catch (error) {
      showFailure(error instanceof Error ? error.message : 'Unknown error')
    } finally {
      setIsTesting(false)
    }
  }

  const updateConnection = async (connection: Connection) => {
    const { label, password, ...fields } = connectionData
    const changes = { ...fields, name: label || connection.name, type: dbType, port }
    const result = await window.api.connections.update(connection.id, {
      ...changes,
      password: password || undefined
    })
    if (result.success) onUpdated({ ...connection, ...changes })
    else {
      setProblem({
        title: "I couldn't save the changes",
        detail: result.message || 'Try again.'
      })
    }
  }

  const openConnection = async () => {
    const address = getDatabaseType(dbType).fileExtensions
      ? connectionData.database.split(/[\\/]/).pop()
      : `${connectionData.host}:${connectionData.port}`
    const { label, password, ...fields } = connectionData
    const name = label || `${dbType} - ${address}`

    const result = await window.api.database.connect({
      type: dbType,
      ...fields,
      password,
      label: name,
      port,
      saveConnection
    })

    if (result.success && result.connectionId) {
      const createdAt = new Date().toISOString()
      onConnected(
        { id: result.connectionId, name, type: dbType, ...fields, port, createdAt },
        saveConnection
      )
    } else {
      showFailure(result.error || result.message)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (isBusy) return
    clearResult()
    setIsConnecting(true)
    try {
      await (editingConnection ? updateConnection(editingConnection) : openConnection())
    } catch (error) {
      showFailure(error instanceof Error ? error.message : 'Unknown error')
    } finally {
      setIsConnecting(false)
    }
  }

  const handleDbTypeChange = (type: string) => {
    setDbType(type)
    clearResult()
    setConnectionData((prev) => ({
      ...prev,
      ...getDatabaseType(type).defaults,
      secure: false,
      allowSelfSigned: false
    }))
  }

  return (
    <Card size="3">
      <form onSubmit={handleSubmit}>
        <Flex direction="column" gap="4">
          <Text size="4" weight="medium">
            {editingConnection ? 'Edit Connection' : 'Connect to Database'}
          </Text>

          <Flex direction="column" gap="3">
            <Flex direction="column" gap="1">
              <Label htmlFor="label">Label</Label>
              <TextField.Root
                id="label"
                value={connectionData.label}
                onChange={(e) => setConnectionData({ ...connectionData, label: e.target.value })}
                placeholder="My Database Connection"
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Label htmlFor="db-type">Database Type</Label>
              <Select.Root value={dbType} onValueChange={handleDbTypeChange}>
                <Select.Trigger id="db-type" className="full-width" />
                <Select.Content>
                  {supportedTypes.map((type) => (
                    <Select.Item key={type} value={type}>
                      {getDatabaseType(type).label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>

            <ConnectionFields
              dbType={dbType}
              values={connectionData}
              onChange={(changes) => {
                clearResult()
                setConnectionData((prev) => ({ ...prev, ...changes }))
              }}
              passwordPlaceholder={
                editingConnection ? 'Leave blank to keep the current password' : 'password'
              }
            />
          </Flex>

          <Flex direction="column" gap="3">
            <Flex align="center" gap="2">
              <Checkbox
                id="readonly-connection"
                checked={connectionData.readonly}
                onCheckedChange={(checked) =>
                  setConnectionData({ ...connectionData, readonly: checked as boolean })
                }
              />
              <Label htmlFor="readonly-connection" size="2">
                Read-only connection (only SELECT queries allowed)
              </Label>
            </Flex>

            {!editingConnection && (
              <Flex align="center" gap="2">
                <Checkbox
                  id="save-connection"
                  checked={saveConnection}
                  onCheckedChange={(checked) => setSaveConnection(checked as boolean)}
                />
                <Label htmlFor="save-connection" size="2">
                  Save this connection for future use
                </Label>
              </Flex>
            )}
            {!hasKeychain && saveConnection && !getDatabaseType(dbType).fileExtensions && (
              <Text size="1" color="gray">
                This computer has no system keychain that DataPup can use. The password is encrypted
                with a key stored in your user folder.
              </Text>
            )}
          </Flex>

          {problem && <ProblemCallout problem={problem} />}
          {hasTested && (
            <Text size="2" color="green" role="status">
              Connection works
            </Text>
          )}

          <Flex gap="3" justify="end">
            <Button
              type="button"
              variant="outline"
              onClick={handleTestConnection}
              loading={isTesting}
              disabled={isBusy}
            >
              Test Connection
            </Button>
            <Button type="button" variant="soft" color="gray" onClick={onCancel} disabled={isBusy}>
              Cancel
            </Button>
            <Button type="submit" loading={isConnecting} disabled={isBusy}>
              {editingConnection ? 'Update' : 'Connect'}
            </Button>
          </Flex>
        </Flex>
      </form>
    </Card>
  )
}
