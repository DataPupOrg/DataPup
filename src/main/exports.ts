import { basename } from 'path'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { ExportRequest, ExportResult } from '../shared/exports'
import { errorMessage } from './database/errors'
import type { TableQueryOptions } from './database/interface'
import type { DatabaseManager } from './database/manager'
import { writeExport, type OnRows } from './exportFile'

const PROGRESS_INTERVAL_MS = 100

export function handleExports(databaseManager: DatabaseManager) {
  const running = new Map<string, { connectionId: string; isCancelled: boolean }>()

  ipcMain.handle('export:start', async (event, request: ExportRequest): Promise<ExportResult> => {
    const { id, connectionId, source, format, fileName } = request
    const { canceled, filePath } = await dialog.showSaveDialog(
      BrowserWindow.fromWebContents(event.sender)!,
      {
        // A slash in a table name would point to another folder
        defaultPath: `${fileName.replace(/[\\/:*?"<>|]/g, '_')}.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }]
      }
    )
    if (canceled || !filePath) return { status: 'cancelled' }

    const state = { connectionId, isCancelled: false }
    running.set(id, state)
    let reportedAt = 0
    const report = (rows: number) => {
      if (Date.now() - reportedAt < PROGRESS_INTERVAL_MS || event.sender.isDestroyed()) return
      reportedAt = Date.now()
      event.sender.send('export:progress', { id, rows })
    }
    const read = (onRows: OnRows) => {
      const write: OnRows = async (rows) => {
        if (state.isCancelled) throw new Error('Export cancelled')
        await onRows(rows)
      }
      return 'sql' in source
        ? databaseManager.streamQuery(connectionId, source.sql, write, id)
        : databaseManager.streamTable(connectionId, source as TableQueryOptions, write, id)
    }

    // Shows that the export has started while the first rows are on their way
    event.sender.send('export:progress', { id, rows: 0 })
    try {
      const rows = await writeExport(filePath, format, read, report)
      return { status: 'saved', path: filePath, rows }
    } catch (error) {
      if (state.isCancelled) return { status: 'cancelled' }
      console.error(`Export to ${basename(filePath)} failed:`, error)
      return { status: 'failed', error: errorMessage(error) }
    } finally {
      running.delete(id)
    }
  })

  ipcMain.handle('export:cancel', async (_, id: string) => {
    const state = running.get(id)
    if (!state) return
    state.isCancelled = true
    // Also stops a query that has not returned any rows yet
    await databaseManager.cancelQuery(state.connectionId, id)
  })
}
