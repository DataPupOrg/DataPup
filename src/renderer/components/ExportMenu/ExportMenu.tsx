import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertDialog, Button, DropdownMenu, Flex, Progress, Text } from '@radix-ui/themes'
import type { ExportFormat, Row } from '../../../shared/exportRows'
import type { ExportProgress, ExportResult, ExportSource } from '../../../shared/exports'
import { exportToCSV, exportToJSON } from '../../utils/exportData'
import { plural } from '../../utils/plural'

interface ExportMenuProps {
  connectionId: string
  /** The button that opens the menu. */
  children: ReactNode
  /** The rows on screen. */
  visible: { label: string; rows: Row[]; fileName: string }
  /** Offered when there are more rows than the ones on screen. */
  all?: { source: ExportSource; fileName: string; rowCount?: number }
}

type ExportState =
  | { step: 'running'; rows: number; isStopping: boolean }
  | { step: 'done'; result: Exclude<ExportResult, { status: 'cancelled' }> }

const FORMATS: ExportFormat[] = ['csv', 'json']

const baseName = (path: string) => path.split(/[\\/]/).pop()

export function ExportMenu({ connectionId, children, visible, all }: ExportMenuProps) {
  const [state, setState] = useState<ExportState | null>(null)
  const activeId = useRef<string | undefined>(undefined)

  useEffect(
    () =>
      window.api.on('export:progress', (_event, { id, rows }: ExportProgress) => {
        // The first report comes once a file is chosen
        if (id !== activeId.current) return
        setState((current) => ({
          step: 'running',
          rows,
          isStopping: current?.step === 'running' && current.isStopping
        }))
      }),
    []
  )

  const exportVisible = (format: ExportFormat) => {
    const save = format === 'csv' ? exportToCSV : exportToJSON
    save(visible.rows, `${visible.fileName}.${format}`)
  }

  const exportAll = async (format: ExportFormat) => {
    if (!all) return
    const id = crypto.randomUUID()
    activeId.current = id
    const { source, fileName } = all
    const result = await window.api.exports.start({ id, connectionId, source, format, fileName })
    activeId.current = undefined
    setState(result.status === 'cancelled' ? null : { step: 'done', result })
  }

  const stop = () => {
    if (state?.step !== 'running' || !activeId.current) return
    setState({ ...state, isStopping: true })
    window.api.exports.cancel(activeId.current)
  }

  const items = (label: string, onSelect: (format: ExportFormat) => void) => (
    <DropdownMenu.Group>
      <DropdownMenu.Label>{label}</DropdownMenu.Label>
      {FORMATS.map((format) => (
        <DropdownMenu.Item key={format} onSelect={() => onSelect(format)}>
          Export as {format.toUpperCase()}
        </DropdownMenu.Item>
      ))}
    </DropdownMenu.Group>
  )

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>{children}</DropdownMenu.Trigger>
        <DropdownMenu.Content>
          {items(visible.label, exportVisible)}
          {all && (
            <>
              <DropdownMenu.Separator />
              {items(all.rowCount ? `All ${plural(all.rowCount, 'row')}` : 'All rows', exportAll)}
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Root>

      <AlertDialog.Root open={state !== null}>
        <AlertDialog.Content maxWidth="420px">
          {state?.step === 'running' && (
            <>
              <AlertDialog.Title>Exporting {all?.fileName}</AlertDialog.Title>
              <AlertDialog.Description size="2" mb="3">
                {all?.rowCount
                  ? `${state.rows.toLocaleString()} of ${plural(all.rowCount, 'row')} saved`
                  : `${plural(state.rows, 'row')} saved`}
              </AlertDialog.Description>
              <Progress
                value={all?.rowCount ? Math.min(100, (state.rows / all.rowCount) * 100) : undefined}
              />
              <Flex mt="4" justify="end">
                <Button variant="soft" color="gray" onClick={stop} disabled={state.isStopping}>
                  {state.isStopping ? 'Stopping' : 'Stop'}
                </Button>
              </Flex>
            </>
          )}
          {state?.step === 'done' && (
            <>
              <AlertDialog.Title>
                {state.result.status === 'saved'
                  ? `Saved ${plural(state.result.rows, 'row')}`
                  : 'The export failed'}
              </AlertDialog.Title>
              <AlertDialog.Description size="2">
                {state.result.status === 'saved' ? (
                  <Text title={state.result.path}>They are in {baseName(state.result.path)}.</Text>
                ) : (
                  <>No file was saved. {state.result.error}</>
                )}
              </AlertDialog.Description>
              <Flex mt="4" justify="end">
                <Button onClick={() => setState(null)}>Done</Button>
              </Flex>
            </>
          )}
        </AlertDialog.Content>
      </AlertDialog.Root>
    </>
  )
}
