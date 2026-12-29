import { Flex, Popover } from '@radix-ui/themes'
import { useUpdates } from '../../contexts/UpdateContext'
import { Button } from '../ui'
import { UpdateMessage } from './UpdateMessage'
import './UpdateNotice.css'

/** The quiet form of the notice, for while a connection is open. */
export function UpdateButton() {
  const { update } = useUpdates()
  if (!update) return null

  return (
    <Popover.Root>
      <Popover.Trigger>
        <Button size="1" variant="soft">
          Update
        </Button>
      </Popover.Trigger>
      <Popover.Content align="end" width="280px">
        <Flex direction="column" gap="3">
          <UpdateMessage update={update} />
        </Flex>
      </Popover.Content>
    </Popover.Root>
  )
}
