import { Button, DropdownMenu, Text } from '@radix-ui/themes'
import { useUpdates, type ManualCheck } from '../../contexts/UpdateContext'
import './UpdateNotice.css'

const CHECK_MESSAGES: Record<ManualCheck, string> = {
  checking: 'Checking for updates',
  latest: 'This is the latest version.',
  failed: "I couldn't check for updates. Try again later."
}

export function VersionMenu() {
  const { version, isAutomatic, manualCheck, setAutomatic, checkNow } = useUpdates()

  return (
    <footer className="version-menu">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          <Button size="1" variant="ghost" color="gray">
            DataPup {version}
            <DropdownMenu.TriggerIcon />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="start" side="top">
          <DropdownMenu.Item disabled={manualCheck === 'checking'} onSelect={checkNow}>
            Check for updates now
          </DropdownMenu.Item>
          <DropdownMenu.CheckboxItem checked={isAutomatic} onCheckedChange={setAutomatic}>
            Check automatically
          </DropdownMenu.CheckboxItem>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <Text size="1" color="gray" role="status">
        {manualCheck && CHECK_MESSAGES[manualCheck]}
      </Text>
    </footer>
  )
}
