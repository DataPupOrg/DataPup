import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  forwardRef,
  useImperativeHandle
} from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { Box, Button, Flex, Text, Table } from '@radix-ui/themes'
import { Monaco } from '@monaco-editor/react'
import { Badge } from '../ui'
import { QueryTabs } from '../QueryTabs/QueryTabs'
import { TableView } from '../TableView/TableView'
import { SqlEditor } from './SqlEditor'
import { CancelledQuery, SlowQuery } from './QueryStates'
import { Ball } from '../Biscuit'
import { EmptyState } from '../EmptyState'
import { ExportMenu } from '../ExportMenu'
import { useIsSlow } from '../../hooks/useIsSlow'
import { ExclamationTriangleIcon, CodeIcon, DownloadIcon, PlayIcon } from '@radix-ui/react-icons'

import { cellText } from '../../../shared/cellText'
import { formatSql } from '../../utils/formatSql'
import { Tab, QueryTab, TableTab, QueryExecutionResult } from '../../types/tabs'
import {
  isSelectQuery,
  hasLimitClause,
  addLimitToQuery,
  mightReturnLargeResultSet
} from '../../utils/queryParser'
import './QueryWorkspace.css'

const DEFAULT_LIMIT = 100

interface RunningQuery {
  id: string
  startedAt: number
}

interface QueryWorkspaceProps {
  connectionId: string
  onOpenTableTab?: (database: string, tableName: string) => void
  onRegisterNewTabHandler?: (handler: () => void) => void
}

export const QueryWorkspace = forwardRef<any, QueryWorkspaceProps>(
  ({ connectionId, onOpenTableTab, onRegisterNewTabHandler }, ref) => {
    const [tabs, setTabs] = useState<Tab[]>([
      {
        id: '1',
        type: 'query',
        title: 'Query 1',
        query: '',
        isDirty: false
      }
    ])
    const [activeTabId, setActiveTabId] = useState('1')
    const [results, setResults] = useState<Record<string, QueryExecutionResult>>({})
    const [runningQueries, setRunningQueries] = useState<Record<string, RunningQuery | undefined>>(
      {}
    )
    const cancelledQueries = useRef(new Set<string>())
    const [selectedText, setSelectedText] = useState('')
    const editorRef = useRef<any>(null)
    const executeQueryRef = useRef<() => void>(() => {})
    const saveQueryRef = useRef<() => void>(() => {})
    const newTabRef = useRef<() => void>(() => {})
    const [formatProblem, setFormatProblem] = useState(false)
    const [showLimitWarning, setShowLimitWarning] = useState(false)
    const [queryLimitOverride, setQueryLimitOverride] = useState(false)

    const activeTab = tabs.find((tab) => tab.id === activeTabId)
    const activeResult = activeTab ? results[activeTab.id] : null
    const runningQuery = activeTab && runningQueries[activeTab.id]
    const isExecuting = Boolean(runningQuery)
    const isSlow = useIsSlow(runningQuery?.startedAt)

    const handleEditorDidMount = useCallback((editor: any, monaco: Monaco) => {
      editorRef.current = editor

      // Add keyboard shortcuts
      editor.addAction({
        id: 'execute-query',
        label: 'Execute Query',
        keybindings: [
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE
        ],
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 1.5,
        run: () => {
          if (executeQueryRef.current) {
            executeQueryRef.current()
          }
        }
      })

      editor.addAction({
        id: 'save-query',
        label: 'Save Query',
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 1.6,
        run: () => {
          if (saveQueryRef.current) {
            saveQueryRef.current()
          }
        }
      })

      editor.addAction({
        id: 'new-query-tab',
        label: 'New Query Tab',
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyN],
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 1.6,
        run: () => {
          if (newTabRef.current) {
            newTabRef.current()
          }
        }
      })
    }, [])

    // Tab management functions
    const handleNewTab = useCallback(() => {
      const newTab: QueryTab = {
        id: Date.now().toString(),
        type: 'query',
        title: `Query ${tabs.length + 1}`,
        query: '',
        isDirty: false
      }
      setTabs((prev) => [...prev, newTab])
      setActiveTabId(newTab.id)
    }, [tabs])

    const handleCloseTab = useCallback(
      (tabId: string) => {
        if (tabs.length === 1) return // Keep at least one tab

        const tabIndex = tabs.findIndex((t) => t.id === tabId)
        const newTabs = tabs.filter((t) => t.id !== tabId)
        setTabs(newTabs)

        // Update active tab if needed
        if (activeTabId === tabId) {
          const newActiveTab = tabIndex > 0 ? newTabs[tabIndex - 1] : newTabs[0]
          setActiveTabId(newActiveTab.id)
        }

        // Clean up results
        setResults(({ [tabId]: _closed, ...rest }) => rest)
      },
      [tabs, activeTabId]
    )

    const handleSelectTab = useCallback((tabId: string) => {
      setActiveTabId(tabId)
      setFormatProblem(false)
      setShowLimitWarning(false)
      setQueryLimitOverride(false)
    }, [])

    const handleUpdateTabTitle = useCallback(
      (tabId: string, title: string) => {
        setTabs(tabs.map((tab) => (tab.id === tabId ? { ...tab, title } : tab)))
      },
      [tabs]
    )

    const handleUpdateTabContent = useCallback((tabId: string, updates: any) => {
      setTabs((prev) => prev.map((tab) => (tab.id === tabId ? { ...tab, ...updates } : tab)))
    }, [])

    // Open table tab from database explorer
    const openTableTab = useCallback((database: string, tableName: string) => {
      const newTab: TableTab = {
        id: Date.now().toString(),
        type: 'table',
        title: `${database}.${tableName}`,
        database,
        tableName,
        filters: [],
        isDirty: false
      }
      setTabs((prev) => [...prev, newTab])
      setActiveTabId(newTab.id)
    }, [])

    // Expose openTableTab to parent component
    React.useEffect(() => {
      if (onOpenTableTab) {
        window.openTableTab = openTableTab
      }
    }, [openTableTab, onOpenTableTab])

    // Update the ref whenever handleNewTab changes
    useEffect(() => {
      newTabRef.current = handleNewTab
    }, [handleNewTab])

    // Register the new tab handler with parent component
    useEffect(() => {
      if (onRegisterNewTabHandler) {
        onRegisterNewTabHandler(handleNewTab)
      }
    }, [handleNewTab, onRegisterNewTabHandler])

    const executeInTab = useCallback(
      async (
        tabId: string,
        queryToExecute: string,
        forceUnlimited = false
      ): Promise<QueryExecutionResult> => {
        let result: QueryExecutionResult
        const queryId = crypto.randomUUID()
        const startTime = Date.now()
        let finalQuery = queryToExecute.trim()
        setRunningQueries((prev) => ({ ...prev, [tabId]: { id: queryId, startedAt: startTime } }))

        try {
          // Check if we should add a limit
          if (
            isSelectQuery(finalQuery) &&
            !hasLimitClause(finalQuery) &&
            !forceUnlimited &&
            !queryLimitOverride
          ) {
            if (mightReturnLargeResultSet(finalQuery)) {
              setShowLimitWarning(true)
              finalQuery = addLimitToQuery(finalQuery, DEFAULT_LIMIT)
            }
          }

          const queryResult = await window.api.database.query(connectionId, finalQuery, queryId)
          const executionTime = Date.now() - startTime

          result = {
            ...queryResult,
            executionTime,
            rowCount: queryResult.data?.length || 0,
            unlimitedSql:
              finalQuery !== queryToExecute.trim() && queryResult.data?.length === DEFAULT_LIMIT
                ? queryToExecute.trim()
                : undefined
          }
        } catch (error) {
          result = {
            success: false,
            message: 'Query execution failed',
            error: error instanceof Error ? error.message : 'Unknown error'
          }
        }

        const wasCancelled = cancelledQueries.current.delete(queryId)
        if (wasCancelled && !result.success) {
          result = {
            success: false,
            message: 'Query cancelled',
            executionTime: Date.now() - startTime,
            cancelled: { sql: finalQuery }
          }
        }

        setResults((prev) => ({ ...prev, [tabId]: result }))
        setRunningQueries((prev) => ({ ...prev, [tabId]: undefined }))
        return result
      },
      [connectionId, queryLimitOverride]
    )

    const cancelQuery = async (queryId: string) => {
      cancelledQueries.current.add(queryId)
      const { success } = await window.api.database.cancelQuery(connectionId, queryId)
      if (!success) cancelledQueries.current.delete(queryId)
      return success
    }

    const executeQuery = useCallback(
      async (queryToExecute: string, forceUnlimited = false) => {
        if (activeTab?.type !== 'query' || isExecuting || !queryToExecute.trim()) return
        await executeInTab(activeTab.id, queryToExecute, forceUnlimited)
      },
      [activeTab, isExecuting, executeInTab]
    )

    const handleExecuteQuery = useCallback(
      async (forceUnlimited = false) => {
        if (!activeTab || activeTab.type !== 'query') return

        let queryToExecute = ''

        // If there's selected text, use only that
        if (selectedText && selectedText.trim()) {
          queryToExecute = selectedText.trim()
        } else {
          // Otherwise use the full editor content
          const currentQuery = editorRef.current?.getValue() || activeTab.query
          queryToExecute = currentQuery.trim()
        }

        await executeQuery(queryToExecute, forceUnlimited)
      },
      [activeTab, selectedText, executeQuery]
    )

    const handleSaveQuery = useCallback(async () => {
      if (!activeTab || activeTab.type !== 'query' || !activeTab.query.trim()) return

      // Use the tab title as the query name
      const name = activeTab.title

      try {
        const connectionInfo = await window.api.database.getConnectionInfo(connectionId)
        const result = await window.api.savedQueries.save({
          name,
          query: activeTab.query,
          connectionType: connectionInfo?.info?.type
        })

        if (result.success) {
          // Update the tab to indicate it's saved
          handleUpdateTabContent(activeTab.id, { isDirty: false })
        }
      } catch (error) {
        console.error('Failed to save query:', error)
      }
    }, [activeTab, connectionId, handleUpdateTabContent])

    // Update the refs whenever handlers change
    useEffect(() => {
      executeQueryRef.current = handleExecuteQuery
    }, [handleExecuteQuery])

    useEffect(() => {
      saveQueryRef.current = handleSaveQuery
    }, [handleSaveQuery])

    // Runs a chat query in its own tab, so it never replaces SQL in an open one.
    const runFromChat = useCallback(
      (chatBlockId: string, query: string, title: string) => {
        const existing = tabs.find((tab) => tab.type === 'query' && tab.chatBlockId === chatBlockId)
        const tabId = existing?.id ?? chatBlockId

        if (existing) {
          handleUpdateTabContent(tabId, { query })
        } else {
          setTabs((prev) => [
            ...prev,
            { id: tabId, type: 'query', title, query, isDirty: true, chatBlockId }
          ])
        }
        handleSelectTab(tabId)
        return executeInTab(tabId, query)
      },
      [tabs, handleUpdateTabContent, handleSelectTab, executeInTab]
    )

    const formatQuery = async () => {
      const { info } = await window.api.database.getConnectionInfo(connectionId)
      const editor = editorRef.current
      if (!editor?.getValue().trim()) return
      try {
        const text = formatSql(editor.getValue(), info?.type)
        editor.pushUndoStop()
        editor.executeEdits('format', [{ range: editor.getModel().getFullModelRange(), text }])
        editor.pushUndoStop()
        setFormatProblem(false)
      } catch {
        setFormatProblem(true)
      }
    }

    // Expose methods for external components
    useImperativeHandle(
      ref,
      () => ({
        updateActiveTabQuery: (query: string, name?: string) => {
          if (activeTab && activeTab.type === 'query') {
            handleUpdateTabContent(activeTab.id, {
              query,
              title: name || activeTab.title,
              isDirty: false
            })
            if (editorRef.current) {
              editorRef.current.setValue(query)
            }
          }
        },
        executeQueryDirectly: async (query: string) => {
          await executeQuery(query)
        },
        runFromChat
      }),
      [activeTab, handleUpdateTabContent, executeQuery, runFromChat]
    )

    const formatResult = (data: any[], result?: QueryExecutionResult) => {
      if (!data || data.length === 0) {
        if (result?.queryType !== 'SELECT') {
          return (
            <Flex align="center" justify="center" height="100%" p="4">
              <Text color="green" size="2" weight="medium">
                ✓ {result?.message}
              </Text>
            </Flex>
          )
        }
        return (
          <EmptyState mood="asleep" title="No rows matched">
            The query worked, but nothing in the database fits it.
          </EmptyState>
        )
      }

      let rows = data
      let columns: string[] = []

      if (Array.isArray(data) && data.length > 0) {
        const firstRow = data[0]
        if (typeof firstRow === 'object' && firstRow !== null) {
          columns = Object.keys(firstRow)
        } else {
          columns = ['value']
          rows = data.map((value) => ({ value }))
        }
      }

      return (
        <Table.Root size="1">
          <Table.Header>
            <Table.Row>
              {columns.map((column) => (
                <Table.ColumnHeaderCell key={column}>
                  <Text size="1" weight="medium">
                    {column}
                  </Text>
                </Table.ColumnHeaderCell>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row, index) => (
              <Table.Row key={index}>
                {columns.map((column) => (
                  <Table.Cell key={column}>
                    <Text size="1">
                      {row[column] !== null && row[column] !== undefined ? (
                        cellText(row[column])
                      ) : (
                        <Text size="1" color="gray">
                          null
                        </Text>
                      )}
                    </Text>
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      )
    }

    return (
      <Box className="query-workspace">
        <Flex direction="column" height="100%">
          {/* Tabs */}
          <Box className="tabs-section" p="2">
            <QueryTabs
              tabs={tabs}
              activeTabId={activeTabId}
              onSelectTab={handleSelectTab}
              onNewTab={handleNewTab}
              onCloseTab={handleCloseTab}
              onUpdateTabTitle={handleUpdateTabTitle}
            />
          </Box>

          {/* Content */}
          {activeTab && activeTab.type === 'query' && (
            <PanelGroup direction="vertical" className="workspace-panels">
              {/* Top panel: Query editor */}
              <Panel defaultSize={50} minSize={30} className="editor-panel">
                <Flex direction="column" height="100%">
                  <Flex justify="between" align="center" p="2" className="editor-header">
                    <Flex align="center" gap="2">
                      {selectedText && (
                        <Badge size="1" variant="soft">
                          Selection
                        </Badge>
                      )}
                    </Flex>
                    <Flex gap="2" align="center">
                      {formatProblem && (
                        <Text size="1" color="gray" role="status">
                          I can&apos;t format this SQL
                        </Text>
                      )}
                      <Button size="1" variant="soft" onClick={formatQuery}>
                        <CodeIcon />
                        Format
                      </Button>
                      <Button
                        size="1"
                        variant="solid"
                        onClick={() => handleExecuteQuery()}
                        disabled={isExecuting || (!activeTab.query && !selectedText.trim())}
                      >
                        {isExecuting ? (
                          <>
                            <Ball />
                            Running
                          </>
                        ) : (
                          <>
                            <PlayIcon />
                            Run
                            <Text size="1" ml="1" style={{ opacity: 0.7 }}>
                              ⌘↵
                            </Text>
                          </>
                        )}
                      </Button>
                    </Flex>
                  </Flex>

                  <Box className="editor-container">
                    <SqlEditor
                      connectionId={connectionId}
                      value={activeTab.query}
                      onChange={(value) => {
                        handleUpdateTabContent(activeTab.id, {
                          query: value || '',
                          isDirty: true
                        })
                        setFormatProblem(false)
                        // Reset limit override when query changes
                        setQueryLimitOverride(false)
                        setShowLimitWarning(false)
                      }}
                      onMount={handleEditorDidMount}
                      onSelectionChange={setSelectedText}
                      height="100%"
                    />
                  </Box>
                </Flex>
              </Panel>

              <PanelResizeHandle className="resize-handle-horizontal" />

              {/* Bottom panel: Results */}
              <Panel defaultSize={50} minSize={20} className="results-panel">
                <Flex direction="column" height="100%">
                  <Flex justify="between" align="center" p="2" className="results-header">
                    <Flex align="center" gap="3">
                      <Text size="2" weight="medium">
                        Results
                      </Text>
                      {!isSlow && activeResult?.success && activeResult.data && (
                        <>
                          <Badge size="1" variant="soft">
                            {activeResult.rowCount || activeResult.data.length} rows
                            {activeResult.data.length === 1000 &&
                              !hasLimitClause(editorRef.current?.getValue() || '') &&
                              ' (limited)'}
                          </Badge>
                          {activeResult.executionTime && (
                            <Badge size="1" variant="soft" color="gray">
                              {activeResult.executionTime}ms
                            </Badge>
                          )}
                        </>
                      )}
                    </Flex>

                    {!isSlow && activeResult?.success && Boolean(activeResult.data?.length) && (
                      <ExportMenu
                        connectionId={connectionId}
                        visible={{
                          label: 'These rows',
                          rows: activeResult.data!,
                          fileName: 'query-results'
                        }}
                        all={
                          activeResult.unlimitedSql
                            ? {
                                source: { sql: activeResult.unlimitedSql },
                                fileName: 'query-results'
                              }
                            : undefined
                        }
                      >
                        <Button size="1" variant="ghost">
                          <DownloadIcon />
                          Export
                        </Button>
                      </ExportMenu>
                    )}
                  </Flex>

                  {/* Limit warning */}
                  {showLimitWarning && activeResult?.rowCount === DEFAULT_LIMIT && (
                    <Box
                      p="2"
                      style={{
                        backgroundColor: 'var(--amber-3)',
                        borderBottom: '1px solid var(--amber-6)'
                      }}
                    >
                      <Flex align="center" justify="between">
                        <Flex align="center" gap="2">
                          <ExclamationTriangleIcon color="var(--amber-11)" />
                          <Text size="1" color="amber" weight="medium">
                            Query limited to {DEFAULT_LIMIT} rows for safety
                          </Text>
                          <Text size="1" color="gray">
                            Remove LIMIT to see all results
                          </Text>
                        </Flex>
                        <Flex gap="2" align="center">
                          <Button
                            size="1"
                            variant="soft"
                            onClick={() => {
                              setShowLimitWarning(false)
                              setQueryLimitOverride(true)
                              handleExecuteQuery(true)
                            }}
                          >
                            Run without limit
                          </Button>
                          <Button
                            size="1"
                            variant="ghost"
                            onClick={() => setShowLimitWarning(false)}
                          >
                            Dismiss
                          </Button>
                        </Flex>
                      </Flex>
                    </Box>
                  )}

                  <Box className="results-content" style={{ flex: 1 }}>
                    {runningQuery && isSlow ? (
                      <SlowQuery
                        key={runningQuery.id}
                        connectionId={connectionId}
                        startedAt={runningQuery.startedAt}
                        onCancel={() => cancelQuery(runningQuery.id)}
                      />
                    ) : activeResult?.cancelled ? (
                      <CancelledQuery
                        sql={activeResult.cancelled.sql}
                        executionTime={activeResult.executionTime ?? 0}
                        onRunAgain={() => executeQuery(activeResult.cancelled!.sql)}
                      />
                    ) : activeResult ? (
                      activeResult.success ? (
                        <Box className="result-table-container">
                          {formatResult(activeResult.data || [], activeResult)}
                        </Box>
                      ) : (
                        <Flex align="center" justify="center" height="100%" p="4">
                          <Box className="error-message">
                            <Text size="2" color="red" weight="medium">
                              {activeResult.message}
                            </Text>
                            {activeResult.error && activeResult.error !== activeResult.message && (
                              <Text size="1" color="red" mt="1" style={{ display: 'block' }}>
                                {activeResult.error}
                              </Text>
                            )}
                          </Box>
                        </Flex>
                      )
                    ) : (
                      <EmptyState mood="asleep" title="Results show up here">
                        Write a query above and run it, or ask the chat for a first draft.
                      </EmptyState>
                    )}
                  </Box>
                </Flex>
              </Panel>
            </PanelGroup>
          )}
          {activeTab && activeTab.type === 'table' && (
            <Box style={{ flex: 1, overflow: 'hidden' }}>
              <TableView
                key={activeTab.id}
                connectionId={connectionId}
                database={activeTab.database}
                tableName={activeTab.tableName}
                onFiltersChange={(filters) => handleUpdateTabContent(activeTab.id, { filters })}
              />
            </Box>
          )}
        </Flex>
      </Box>
    )
  }
)

QueryWorkspace.displayName = 'QueryWorkspace'
