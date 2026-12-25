import { useState, useEffect } from 'react'
import { Button, Input, Label, Dialog, Flex, Select, Text, Card } from '../ui'
import { TextField, Checkbox } from '@radix-ui/themes'
import { getDatabaseType } from '../../lib/databaseTypes'
import { ConnectionFields } from './ConnectionFields'
import './DatabaseConnection.css'

interface DatabaseConnectionProps {
  onConnectionSuccess?: (connection: any) => void
  onCancel?: () => void
  inline?: boolean
  editingConnection?: any
}

export function DatabaseConnection({
  onConnectionSuccess,
  onCancel,
  inline = false,
  editingConnection
}: DatabaseConnectionProps) {
  const [open, setOpen] = useState(false)
  const [dbType, setDbType] = useState('clickhouse')
  const [saveConnection, setSaveConnection] = useState(true)
  const [isConnecting, setIsConnecting] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)
  const [supportedTypes, setSupportedTypes] = useState<string[]>(['clickhouse'])
  const [connectionData, setConnectionData] = useState({
    label: '',
    ...getDatabaseType('clickhouse').defaults,
    password: '',
    secure: false,
    readonly: false
  })
  const [availableDatabases, setAvailableDatabases] = useState<string[]>([])
  const [isDiscoveringDatabases, setIsDiscoveringDatabases] = useState(false)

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
  }, [])

  const handleTestConnection = async () => {
    try {
      setIsTesting(true)
      setTestResult(null)

      let testConfig = {
        type: dbType,
        ...connectionData,
        port: parseInt(connectionData.port) || 0
      }

      // If editing and password is empty, get the original password from storage
      if (editingConnection && !connectionData.password) {
        const fullConnectionResult = await window.api.connections.getById(editingConnection.id)
        if (fullConnectionResult.success && fullConnectionResult.connection) {
          testConfig.password = fullConnectionResult.connection.password
        }
      }

      const result = await window.api.database.testConnection(testConfig)

      setTestResult({
        success: result.success,
        message: result.message || (result.success ? 'Connection successful!' : 'Connection failed')
      })
    } catch (error) {
      console.error('Test connection error:', error)
      setTestResult({
        success: false,
        message: 'Test connection error occurred'
      })
    } finally {
      setIsTesting(false)
    }
  }

  const handleConnect = async () => {
    try {
      setIsConnecting(true)

      if (editingConnection) {
        // Handle editing existing connection
        const updateResult = await window.api.connections.update(editingConnection.id, {
          name: connectionData.label,
          type: dbType,
          host: connectionData.host,
          port: parseInt(connectionData.port) || 0,
          database: connectionData.database,
          username: connectionData.username,
          password: connectionData.password || undefined, // Only update if password is provided
          secure: connectionData.secure,
          readonly: connectionData.readonly
        })

        if (updateResult.success) {
          console.log('Connection updated:', updateResult)
          resetForm()
          // Notify parent component with updated connection
          if (onConnectionSuccess) {
            const updatedConnection = {
              ...editingConnection,
              name: connectionData.label,
              type: dbType,
              host: connectionData.host,
              port: parseInt(connectionData.port) || 0,
              database: connectionData.database,
              username: connectionData.username,
              secure: connectionData.secure,
              readonly: connectionData.readonly
            }
            onConnectionSuccess(updatedConnection)
          }
        } else {
          console.error('Update failed:', updateResult.message)
          alert(`Update failed: ${updateResult.message}`)
        }
      } else {
        // Handle new connection
        const address = getDatabaseType(dbType).fileExtensions
          ? connectionData.database.split(/[\\/]/).pop()
          : `${connectionData.host}:${connectionData.port}`
        const connectionName = connectionData.label || `${dbType} - ${address}`
        const result = await window.api.database.connect({
          type: dbType,
          ...connectionData,
          label: connectionName,
          port: parseInt(connectionData.port) || 0,
          saveConnection
        })

        if (result.success) {
          console.log('Connected:', result.message)
          resetForm()
          // Notify parent component
          if (onConnectionSuccess && result.connectionId) {
            // Create a connection object for the parent component
            const connection = {
              id: result.connectionId,
              name: connectionName,
              type: dbType,
              host: connectionData.host,
              port: parseInt(connectionData.port) || 0,
              database: connectionData.database,
              username: connectionData.username,
              secure: connectionData.secure,
              createdAt: new Date().toISOString()
            }
            // Only call onConnectionSuccess if the connection should be saved
            if (saveConnection) {
              onConnectionSuccess(connection)
            }
          }
        } else {
          console.error('Connection failed:', result.message)
          alert(`Connection failed: ${result.message}`)
        }
      }
    } catch (error) {
      console.error('Connection error:', error)
      alert('Connection error occurred')
    } finally {
      setIsConnecting(false)
    }
  }

  const handleDiscoverDatabases = async () => {
    try {
      setIsDiscoveringDatabases(true)
      setAvailableDatabases([])

      // Test connection first
      const testResult = await window.api.database.testConnection({
        type: dbType,
        ...connectionData,
        port: parseInt(connectionData.port) || 0
      })

      if (testResult.success) {
        // If test succeeds, try to get databases
        const result = await window.api.database.connect({
          type: dbType,
          ...connectionData,
          port: parseInt(connectionData.port) || 0,
          saveConnection: false
        })

        if (result.success && result.connectionId) {
          const databasesResult = await window.api.database.getDatabases(result.connectionId)
          if (databasesResult.success && databasesResult.databases) {
            setAvailableDatabases(databasesResult.databases)
          }
          // Disconnect the test connection
          await window.api.database.disconnect(result.connectionId)
        }
      }
    } catch (error) {
      console.error('Error discovering databases:', error)
    } finally {
      setIsDiscoveringDatabases(false)
    }
  }

  const handleDbTypeChange = (type: string) => {
    setDbType(type)
    setTestResult(null)
    setConnectionData((prev) => ({ ...prev, ...getDatabaseType(type).defaults, secure: false }))
  }

  const resetForm = () => {
    setConnectionData({
      label: '',
      ...getDatabaseType('clickhouse').defaults,
      password: '',
      secure: false,
      readonly: false
    })
    setDbType('clickhouse')
    setSaveConnection(true)
    setTestResult(null)
  }

  const handleCancel = () => {
    resetForm()
    if (inline && onCancel) {
      onCancel()
    } else {
      setOpen(false)
    }
  }

  const isElectron = () => {
    return navigator.userAgent.toLowerCase().includes('electron')
  }

  // Inline form mode
  if (inline) {
    return (
      <Card className={isElectron() ? 'card-electron' : 'card-web'}>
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
              onChange={(changes) => setConnectionData((prev) => ({ ...prev, ...changes }))}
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
          </Flex>

          {testResult && (
            <Text size="2" color={testResult.success ? 'green' : 'red'}>
              {testResult.message}
            </Text>
          )}

          <Flex gap="3" justify="end">
            <Button
              variant="outline"
              onClick={handleTestConnection}
              disabled={isConnecting || isTesting}
            >
              {isTesting ? 'Testing...' : 'Test Connection'}
            </Button>
            <Button
              variant="soft"
              color="gray"
              onClick={handleCancel}
              disabled={isConnecting || isTesting}
            >
              Cancel
            </Button>
            <Button onClick={handleConnect} disabled={isConnecting || isTesting}>
              {isConnecting
                ? editingConnection
                  ? 'Updating...'
                  : 'Connecting...'
                : editingConnection
                  ? 'Update'
                  : 'Connect'}
            </Button>
          </Flex>
        </Flex>
      </Card>
    )
  }

  // Dialog mode (original behavior)
  return (
    <>
      <Button size="1" onClick={() => setOpen(true)}>
        {editingConnection ? 'Edit Connection' : 'Connect to Database'}
      </Button>

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Content maxWidth="450px">
          <Dialog.Title>
            {editingConnection ? 'Edit Connection' : 'Connect to Database'}
          </Dialog.Title>
          <Dialog.Description size="2" mb="4">
            {editingConnection
              ? 'Update your database connection details'
              : 'Enter your database connection details'}
          </Dialog.Description>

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
              onChange={(changes) => setConnectionData((prev) => ({ ...prev, ...changes }))}
              passwordPlaceholder={
                editingConnection ? 'Leave blank to keep the current password' : 'password'
              }
            />
          </Flex>

          <Flex direction="column" gap="3" mt="4">
            <Flex align="center" gap="2">
              <Checkbox
                id="readonly-connection-dialog"
                checked={connectionData.readonly}
                onCheckedChange={(checked) =>
                  setConnectionData({ ...connectionData, readonly: checked as boolean })
                }
              />
              <Label htmlFor="readonly-connection-dialog" size="2">
                Read-only connection (only SELECT queries allowed)
              </Label>
            </Flex>

            {!editingConnection && (
              <Flex align="center" gap="2">
                <Checkbox
                  id="save-connection-dialog"
                  checked={saveConnection}
                  onCheckedChange={(checked) => setSaveConnection(checked as boolean)}
                />
                <Label htmlFor="save-connection-dialog" size="2">
                  Save this connection for future use
                </Label>
              </Flex>
            )}
          </Flex>

          {testResult && (
            <Text size="2" color={testResult.success ? 'green' : 'red'} mt="2">
              {testResult.message}
            </Text>
          )}

          <Flex gap="3" mt="4" justify="end">
            <Button
              variant="outline"
              onClick={handleTestConnection}
              disabled={isConnecting || isTesting}
            >
              {isTesting ? 'Testing...' : 'Test Connection'}
            </Button>
            <Dialog.Close>
              <Button variant="soft" color="gray" disabled={isConnecting || isTesting}>
                Cancel
              </Button>
            </Dialog.Close>
            <Button onClick={handleConnect} disabled={isConnecting || isTesting}>
              {isConnecting
                ? editingConnection
                  ? 'Updating...'
                  : 'Connecting...'
                : editingConnection
                  ? 'Update'
                  : 'Connect'}
            </Button>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </>
  )
}
