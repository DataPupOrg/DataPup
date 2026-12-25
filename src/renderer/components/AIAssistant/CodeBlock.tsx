import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { useTheme } from '../../hooks/useTheme'

const blockStyle = {
  margin: 0,
  padding: '12px 14px',
  borderRadius: 0,
  background: 'var(--gray-2)',
  fontSize: '12.5px'
}

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const { theme } = useTheme()

  return (
    <SyntaxHighlighter
      language={language}
      style={theme.appearance === 'dark' ? oneDark : oneLight}
      customStyle={blockStyle}
      codeTagProps={{ style: { background: 'none', fontFamily: 'var(--code-font-family)' } }}
    >
      {code}
    </SyntaxHighlighter>
  )
}
