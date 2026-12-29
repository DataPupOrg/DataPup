import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { Box, Flex, Text, Badge } from '@radix-ui/themes'
import { Button } from '../ui'
import { AIAssistant } from '../AIAssistant'
import { LeftSidebar } from '../LeftSidebar'
import { QueryWorkspace } from '../QueryWorkspace/QueryWorkspace'
import { ThemeSwitcher } from '../ThemeSwitcher'
import { UpdateButton } from '../UpdateNotice'
import { ChatProvider } from '../../contexts/ChatContext'
import { useState, useEffect, useRef } from 'react'
import type { QueryExecutionResult } from '../../types/tabs'
import './ActiveConnectionLayout.css'

const CHAT_OPEN_KEY = 'datapup-chat-open'

interface ActiveConnectionLayoutProps {
  connectionId: string
  connectionName: string
  onDisconnect?: () => void
}

export function ActiveConnectionLayout({
  connectionId,
  connectionName,
  onDisconnect
}: ActiveConnectionLayoutProps) {
  const [isReadOnly, setIsReadOnly] = useState(false)
  const [isChatOpen, setIsChatOpen] = useState(
    () => localStorage.getItem(CHAT_OPEN_KEY) !== 'false'
  )
  const queryWorkspaceRef = useRef<any>(null)
  const newTabHandlerRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const checkReadOnly = async () => {
      try {
        const response = await window.api.database.isReadOnly(connectionId)
        setIsReadOnly(response.isReadOnly || false)
      } catch (error) {
        console.error('Error checking read-only status:', error)
      }
    }
    checkReadOnly()
  }, [connectionId])

  useEffect(() => {
    localStorage.setItem(CHAT_OPEN_KEY, String(isChatOpen))
  }, [isChatOpen])

  // Cmd+N / Ctrl+N opens a query tab, Cmd+J / Ctrl+J shows or hides the chat
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'n') {
        event.preventDefault()
        if (newTabHandlerRef.current) {
          newTabHandlerRef.current()
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'j') {
        event.preventDefault()
        setIsChatOpen((open) => !open)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const handleOpenTableTab = (database: string, tableName: string) => {
    if (window.openTableTab) {
      window.openTableTab(database, tableName)
    }
  }

  const handleSelectQuery = (query: string, name?: string) => {
    if (queryWorkspaceRef.current?.updateActiveTabQuery) {
      queryWorkspaceRef.current.updateActiveTabQuery(query, name)
    }
  }

  const handleRunQuery = (query: string) => {
    if (queryWorkspaceRef.current?.executeQueryDirectly) {
      queryWorkspaceRef.current.executeQueryDirectly(query)
    }
  }

  const handleRunFromChat = async (
    blockId: string,
    query: string,
    title: string
  ): Promise<QueryExecutionResult> => queryWorkspaceRef.current.runFromChat(blockId, query, title)

  return (
    <ChatProvider
      key={connectionId}
      connectionId={connectionId}
      onRunQuery={handleRunFromChat}
      onShowChat={() => setIsChatOpen(true)}
    >
      <Box className="active-connection-layout">
        {/* Header bar */}
        <Flex className="connection-header" justify="between" align="center" p="2">
          <Flex align="center" gap="2">
            <Text size="2" weight="medium">
              {connectionName}
            </Text>
            {isReadOnly && (
              <Badge size="1" color="amber" variant="soft">
                READ-ONLY
              </Badge>
            )}
          </Flex>
          <Flex align="center" gap="2">
            {!isChatOpen && (
              <Button size="1" onClick={() => setIsChatOpen(true)}>
                Open chat
              </Button>
            )}
            <UpdateButton />
            <ThemeSwitcher size="1" />
            <Button size="1" variant="soft" color="red" onClick={onDisconnect}>
              Disconnect
            </Button>
          </Flex>
        </Flex>

        <PanelGroup direction="horizontal" className="panel-group">
          {/* Left sidebar with navigation */}
          <Panel
            id="explorer"
            order={1}
            defaultSize={18}
            minSize={15}
            maxSize={40}
            className="explorer-panel"
          >
            <LeftSidebar
              connectionId={connectionId}
              onTableDoubleClick={handleOpenTableTab}
              onSelectQuery={handleSelectQuery}
              onRunQuery={handleRunQuery}
            />
          </Panel>

          <PanelResizeHandle className="resize-handle" />

          {/* Query workspace */}
          <Panel id="workspace" order={2} defaultSize={50} minSize={25} className="workspace-panel">
            <QueryWorkspace
              ref={queryWorkspaceRef}
              connectionId={connectionId}
              onOpenTableTab={handleOpenTableTab}
              onRegisterNewTabHandler={(handler) => {
                newTabHandlerRef.current = handler
              }}
            />
          </Panel>

          {isChatOpen && (
            <>
              <PanelResizeHandle className="resize-handle" />
              <Panel id="chat" order={3} defaultSize={32} minSize={24} maxSize={50}>
                <AIAssistant onClose={() => setIsChatOpen(false)} />
              </Panel>
            </>
          )}
        </PanelGroup>
      </Box>
    </ChatProvider>
  )
}
