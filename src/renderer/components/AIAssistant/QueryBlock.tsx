import { useEffect, useRef, useState } from 'react'
import { Button, Callout, Flex, Text } from '@radix-ui/themes'
import { useChatContext } from '../../contexts/ChatContext'
import { CodeBlock } from './CodeBlock'
import { TakeawayNote } from './TakeawayNote'

interface QueryBlockProps {
  blockId: string
  sql: string
  title: string
  /** False while the query is still being written. */
  isComplete: boolean
}

const plural = (count: number, word: string) =>
  `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`

export function QueryBlock({ blockId, sql, title, isComplete }: QueryBlockProps) {
  const { runs, runQuery, ask, isWorking } = useChatContext()
  const [isCopied, setIsCopied] = useState(false)
  const run = runs[blockId]
  const isRunning = run?.status === 'running'
  const blockRef = useRef<HTMLDivElement>(null)
  const outcome = run?.takeaway?.status ?? run?.status

  // The error or the takeaway opens below the query, which may be at the bottom of the chat
  useEffect(() => {
    if (outcome) blockRef.current?.scrollIntoView({ block: 'nearest' })
  }, [outcome])

  const handleCopy = async () => {
    await navigator.clipboard.writeText(sql)
    setIsCopied(true)
    setTimeout(() => setIsCopied(false), 1500)
  }

  const handleFix = () =>
    ask(
      'Fix this query',
      `This query failed. Find the cause and give me a corrected one.\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nError: ${run?.error}`
    )

  return (
    <div className="chat-query" ref={blockRef}>
      <CodeBlock code={sql} language="sql" />
      <Flex className="chat-query-actions" align="center" gap="3" wrap="wrap">
        <Button
          size="1"
          loading={isRunning}
          disabled={!isComplete || isRunning}
          onClick={() => runQuery(blockId, sql, title)}
        >
          {run && !isRunning ? 'Run again' : 'Run'}
        </Button>
        <Button size="1" variant="ghost" color="gray" disabled={!isComplete} onClick={handleCopy}>
          {isCopied ? 'Copied' : 'Copy'}
        </Button>
        <Text size="1" color="gray" ml="auto" role="status">
          {isRunning && 'Running'}
          {run?.status === 'done' &&
            `${plural(run.rowCount ?? 0, 'row')} in ${(run.executionTime ?? 0).toLocaleString()} ms`}
          {run?.status === 'failed' && 'Failed'}
        </Text>
      </Flex>
      {run?.status === 'failed' && (
        <Callout.Root color="red" size="1" role="alert" className="chat-query-error">
          <Callout.Text>{run.error}</Callout.Text>
          <Button size="1" variant="soft" disabled={isWorking} onClick={handleFix}>
            Fix this query
          </Button>
        </Callout.Root>
      )}
      {run?.takeaway && <TakeawayNote takeaway={run.takeaway} />}
    </div>
  )
}
