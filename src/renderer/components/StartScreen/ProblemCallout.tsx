import { useEffect, useRef, type ReactNode } from 'react'
import { Callout, Flex, Text } from '@radix-ui/themes'
import type { ConnectionProblem } from '../../lib/connectionProblem'

interface ProblemCalloutProps {
  problem: ConnectionProblem
  children?: ReactNode
}

export function ProblemCallout({ problem, children }: ProblemCalloutProps) {
  const ref = useRef<HTMLDivElement>(null)

  // scrollIntoView returns a promise in newer Chromium, which React would take for a cleanup
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [problem])

  return (
    <Callout.Root ref={ref} color="red" size="1" role="alert" className="connection-problem">
      <Text size="2" weight="bold">
        {problem.title}
      </Text>
      <Text size="2">{problem.detail}</Text>
      {children && <Flex gap="2">{children}</Flex>}
    </Callout.Root>
  )
}
