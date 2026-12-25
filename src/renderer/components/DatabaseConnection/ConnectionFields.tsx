import { Checkbox, TextField } from '@radix-ui/themes'
import { Button, Flex, Label } from '../ui'
import { getDatabaseType } from '../../lib/databaseTypes'

interface ConnectionValues {
  host: string
  port: string
  database: string
  username: string
  password: string
  secure: boolean
  allowSelfSigned: boolean
}

interface ConnectionFieldsProps {
  dbType: string
  values: ConnectionValues
  onChange: (changes: Partial<ConnectionValues>) => void
  passwordPlaceholder: string
}

export function ConnectionFields({
  dbType,
  values,
  onChange,
  passwordPlaceholder
}: ConnectionFieldsProps) {
  const { defaults, secure, fileExtensions } = getDatabaseType(dbType)

  if (fileExtensions) {
    const chooseFile = async () => {
      const path = await window.api.database.chooseFile(fileExtensions)
      if (path) onChange({ database: path })
    }

    return (
      <Flex direction="column" gap="1">
        <Label htmlFor="database">Database file</Label>
        <Flex gap="2">
          <TextField.Root
            id="database"
            className="full-width"
            value={values.database}
            onChange={(e) => onChange({ database: e.target.value })}
            placeholder={`/path/to/database.${fileExtensions[0]}`}
          />
          <Button type="button" variant="outline" onClick={chooseFile}>
            Browse
          </Button>
        </Flex>
      </Flex>
    )
  }

  const handleSecureChange = (checked: boolean) => {
    const from = checked ? defaults.port : secure?.port
    const to = checked ? secure?.port : defaults.port
    onChange({ secure: checked, port: to && values.port === from ? to : values.port })
  }

  return (
    <>
      <Flex gap="3">
        <Flex direction="column" gap="1" flexGrow="3" flexBasis="0">
          <Label htmlFor="host">Host</Label>
          <TextField.Root
            id="host"
            value={values.host}
            onChange={(e) => onChange({ host: e.target.value })}
            placeholder="localhost"
          />
        </Flex>
        <Flex direction="column" gap="1" flexGrow="1" flexBasis="0">
          <Label htmlFor="port">Port</Label>
          <TextField.Root
            id="port"
            value={values.port}
            onChange={(e) => onChange({ port: e.target.value })}
            placeholder={defaults.port}
          />
        </Flex>
      </Flex>

      <Flex direction="column" gap="1">
        <Label htmlFor="database">Database</Label>
        <TextField.Root
          id="database"
          value={values.database}
          onChange={(e) => onChange({ database: e.target.value })}
          placeholder="my_database"
        />
      </Flex>

      <Flex gap="3">
        <Flex direction="column" gap="1" flexGrow="1" flexBasis="0">
          <Label htmlFor="username">Username</Label>
          <TextField.Root
            id="username"
            value={values.username}
            onChange={(e) => onChange({ username: e.target.value })}
            placeholder="username"
          />
        </Flex>
        <Flex direction="column" gap="1" flexGrow="1" flexBasis="0">
          <Label htmlFor="password">Password</Label>
          <TextField.Root
            id="password"
            type="password"
            value={values.password}
            onChange={(e) => onChange({ password: e.target.value })}
            placeholder={passwordPlaceholder}
          />
        </Flex>
      </Flex>

      {secure && (
        <Flex align="center" gap="2">
          <Checkbox
            id="secure-connection"
            checked={values.secure}
            onCheckedChange={(checked) => handleSecureChange(checked === true)}
          />
          <Label htmlFor="secure-connection" size="2">
            Use secure connection ({secure.label})
          </Label>
        </Flex>
      )}
      {secure && values.secure && (
        <Flex align="center" gap="2">
          <Checkbox
            id="allow-self-signed"
            checked={values.allowSelfSigned}
            onCheckedChange={(checked) => onChange({ allowSelfSigned: checked === true })}
          />
          <Label htmlFor="allow-self-signed" size="2">
            Accept a certificate that cannot be verified, such as a self-signed one
          </Label>
        </Flex>
      )}
    </>
  )
}
