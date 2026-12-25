import ReactMarkdown from 'react-markdown'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { Box, Button, Card, Flex, Text } from '@radix-ui/themes'

interface MessageRendererProps {
  content: string
  sqlQuery?: string
  onRunQuery?: (query: string) => void
}

export function MessageRenderer({ content, sqlQuery, onRunQuery }: MessageRendererProps) {
  return (
    <Box>
      <ReactMarkdown
        // Loading an image could send query results to the host in its URL
        disallowedElements={['img']}
        components={{
          code({ node: _node, className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || '')
            const language = match ? match[1] : ''

            if (language === 'sql' || language === 'SQL') {
              return (
                <Box my="2">
                  <Flex direction="column" gap="2">
                    <SyntaxHighlighter
                      language="sql"
                      style={oneDark}
                      customStyle={{
                        margin: 0,
                        borderRadius: 'var(--radius-2)',
                        fontSize: '13px'
                      }}
                    >
                      {String(children).replace(/\n$/, '')}
                    </SyntaxHighlighter>
                    {onRunQuery && (
                      <Button
                        size="1"
                        onClick={() => onRunQuery(String(children).replace(/\n$/, ''))}
                      >
                        ▶ Run Query
                      </Button>
                    )}
                  </Flex>
                </Box>
              )
            }

            if (language) {
              return (
                <Box my="2">
                  <SyntaxHighlighter
                    language={language}
                    style={oneDark}
                    customStyle={{
                      margin: 0,
                      borderRadius: 'var(--radius-2)',
                      fontSize: '13px'
                    }}
                  >
                    {String(children).replace(/\n$/, '')}
                  </SyntaxHighlighter>
                </Box>
              )
            }

            return (
              <code className={className} {...props}>
                {children}
              </code>
            )
          },
          p({ children }) {
            return (
              <Text as="p" size="2" style={{ marginBottom: '0.5em' }}>
                {children}
              </Text>
            )
          },
          ul({ children }) {
            return (
              <Box asChild>
                <ul style={{ marginLeft: '1.5em', marginBottom: '0.5em' }}>{children}</ul>
              </Box>
            )
          },
          ol({ children }) {
            return (
              <Box asChild>
                <ol style={{ marginLeft: '1.5em', marginBottom: '0.5em' }}>{children}</ol>
              </Box>
            )
          },
          li({ children }) {
            return (
              <Text asChild size="2">
                <li style={{ marginBottom: '0.25em' }}>{children}</li>
              </Text>
            )
          },
          h1({ children }) {
            return (
              <Text asChild size="5" weight="bold">
                <h1 style={{ marginBottom: '0.5em' }}>{children}</h1>
              </Text>
            )
          },
          h2({ children }) {
            return (
              <Text asChild size="4" weight="bold">
                <h2 style={{ marginBottom: '0.5em' }}>{children}</h2>
              </Text>
            )
          },
          h3({ children }) {
            return (
              <Text asChild size="3" weight="bold">
                <h3 style={{ marginBottom: '0.5em' }}>{children}</h3>
              </Text>
            )
          },
          blockquote({ children }) {
            return (
              <Box
                style={{
                  borderLeft: '3px solid var(--gray-6)',
                  paddingLeft: '1em',
                  marginBottom: '0.5em'
                }}
              >
                {children}
              </Box>
            )
          }
        }}
      >
        {content}
      </ReactMarkdown>

      {/* If there's a separate SQL query (for backwards compatibility) */}
      {sqlQuery && !content.includes(sqlQuery) && (
        <Box mt="3">
          <Card size="1">
            <Flex direction="column" gap="2">
              <Text size="1" weight="medium" color="gray">
                Generated SQL:
              </Text>
              <SyntaxHighlighter
                language="sql"
                style={oneDark}
                customStyle={{
                  margin: 0,
                  borderRadius: 'var(--radius-2)',
                  fontSize: '13px'
                }}
              >
                {sqlQuery}
              </SyntaxHighlighter>
              {onRunQuery && (
                <Button size="1" onClick={() => onRunQuery(sqlQuery)}>
                  ▶ Run Query
                </Button>
              )}
            </Flex>
          </Card>
        </Box>
      )}
    </Box>
  )
}
