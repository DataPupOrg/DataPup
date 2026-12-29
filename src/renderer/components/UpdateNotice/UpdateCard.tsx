import { IconButton } from '@radix-ui/themes'
import { Cross2Icon } from '@radix-ui/react-icons'
import { useUpdates } from '../../contexts/UpdateContext'
import { UpdateMessage } from './UpdateMessage'
import './UpdateNotice.css'

export function UpdateCard() {
  const { update, dismiss } = useUpdates()
  if (!update) return null

  return (
    <div className="update-card" role="status">
      <UpdateMessage update={update} />
      <IconButton
        variant="ghost"
        color="gray"
        aria-label="Hide until the next version"
        onClick={dismiss}
      >
        <Cross2Icon />
      </IconButton>
    </div>
  )
}
