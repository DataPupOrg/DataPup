import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertDialog, Button, Flex, Text, TextField } from '@radix-ui/themes'

interface ConfirmDialogProps {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel?: () => void
  /** Has to be typed before the action can go ahead. */
  typeToConfirm?: { label: string; value: string }
}

function Warning() {
  return (
    <svg viewBox="0 0 84 84" width="56" height="56" aria-hidden="true">
      <path
        d="M42 12L76 72H8Z"
        fill="var(--red-3)"
        stroke="var(--red-9)"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path d="M42 34V52M42 61V62" stroke="var(--red-9)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  )
}

function Body({
  onOpenChange,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  typeToConfirm
}: Omit<ConfirmDialogProps, 'isOpen'>) {
  const [typed, setTyped] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const isConfirmed = !typeToConfirm || typed.trim() === typeToConfirm.value

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!isConfirmed) return
    onOpenChange(false)
    onConfirm()
  }

  const handleOpenFocus = (event: Event) => {
    if (!inputRef.current) return
    event.preventDefault()
    inputRef.current.focus()
  }

  return (
    <AlertDialog.Content maxWidth="420px" onOpenAutoFocus={handleOpenFocus}>
      <form onSubmit={handleSubmit}>
        {typeToConfirm && <Warning />}
        <AlertDialog.Title mt={typeToConfirm ? '2' : undefined}>{title}</AlertDialog.Title>
        <AlertDialog.Description size="2">{children}</AlertDialog.Description>
        {typeToConfirm && (
          <Text as="label" size="2" color="gray" mt="4" style={{ display: 'block' }}>
            {typeToConfirm.label}
            <TextField.Root
              ref={inputRef}
              mt="1"
              autoComplete="off"
              spellCheck={false}
              placeholder={typeToConfirm.value}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              style={{ fontFamily: 'var(--code-font-family)' }}
            />
          </Text>
        )}
        <Flex gap="3" mt="4" justify="end">
          <AlertDialog.Cancel>
            <Button type="button" variant="soft" color="gray" onClick={onCancel}>
              {cancelLabel}
            </Button>
          </AlertDialog.Cancel>
          <Button type="submit" color="red" disabled={!isConfirmed}>
            {confirmLabel}
          </Button>
        </Flex>
      </form>
    </AlertDialog.Content>
  )
}

export function ConfirmDialog({ isOpen, ...body }: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={isOpen} onOpenChange={body.onOpenChange}>
      {/* Mounted anew each time, so that typed text never carries over */}
      {isOpen && <Body {...body} />}
    </AlertDialog.Root>
  )
}
