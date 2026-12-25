import type { ReactNode } from 'react'
import { Flex, Text } from '@radix-ui/themes'
import { useQuietMode } from '../../hooks/useQuietMode'
import { Biscuit, type BiscuitMood } from '../Biscuit'
import './EmptyState.css'

interface EmptyStateProps {
  mood: BiscuitMood
  title: string
  /** What to do next. */
  children?: ReactNode
  actions?: ReactNode
}

/** Fills a panel that has nothing else to show. */
export function EmptyState({ mood, title, children, actions }: EmptyStateProps) {
  const { isQuiet } = useQuietMode()

  return (
    <div className="empty-state">
      <div className="empty-state-content">
        {!isQuiet && <Biscuit mood={mood} size={64} />}
        <Text as="p" size="3" weight="bold" mt="2" role="status">
          {title}
        </Text>
        {children && (
          <Text as="p" size="2" color="gray">
            {children}
          </Text>
        )}
        {actions && (
          <Flex gap="2" mt="3" wrap="wrap" justify="center">
            {actions}
          </Flex>
        )}
      </div>
    </div>
  )
}
