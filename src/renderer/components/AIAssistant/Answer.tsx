import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useMemo } from 'react'
import type { ChatTurn } from '../../lib/chat/turns'
import { CodeBlock } from './CodeBlock'
import { QueryBlock } from './QueryBlock'

/** The answer as Markdown, with Run and Copy on every SQL block. */
export function Answer({ turn }: { turn: ChatTurn }) {
  const { id, question, text, status } = turn
  const isComplete = status !== 'working' && status !== 'stopped'

  const components = useMemo<Components>(
    () => ({
      pre: ({ children }) => <>{children}</>,
      code({ node, className, children }) {
        const code = String(children).replace(/\n$/, '')
        const language = /language-(\w+)/.exec(className ?? '')?.[1].toLowerCase()
        const start = node?.position?.start.offset ?? 0
        const isBlock = language !== undefined || code.includes('\n')

        if (language === 'sql') {
          return (
            <QueryBlock
              blockId={`${id}-${start}`}
              sql={code}
              title={question}
              isComplete={isComplete}
            />
          )
        }
        if (isBlock) {
          return (
            <div className="chat-query">
              <CodeBlock code={code} language={language ?? 'text'} />
            </div>
          )
        }
        return <code>{children}</code>
      },
      table: ({ children }) => (
        <div className="chat-table">
          <table>{children}</table>
        </div>
      )
    }),
    [id, question, isComplete]
  )

  return (
    <div className="chat-answer">
      <ReactMarkdown
        // Loading an image could send query results to the host in its URL
        disallowedElements={['img']}
        remarkPlugins={[remarkGfm]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
