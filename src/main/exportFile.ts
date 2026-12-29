import { open, rename, rm } from 'fs/promises'
import { createSerializer, type ExportFormat, type Row } from '../shared/exportRows'

export type OnRows = (rows: Row[]) => Promise<void>

/**
 * Writes rows to a file as they are read. The file only gets its name once it is
 * complete, so a failed export never replaces a file or leaves half of one.
 */
export async function writeExport(
  path: string,
  format: ExportFormat,
  read: (onRows: OnRows) => Promise<void>,
  onProgress: (rows: number) => void = () => {}
): Promise<number> {
  const partPath = `${path}.part`
  const serializer = createSerializer(format)
  let count = 0

  try {
    const file = await open(partPath, 'w')
    try {
      await read(async (rows) => {
        await file.appendFile(serializer.batch(rows))
        count += rows.length
        onProgress(count)
      })
      await file.appendFile(serializer.end())
    } finally {
      await file.close()
    }
    await rename(partPath, path)
    return count
  } catch (error) {
    await rm(partPath, { force: true })
    throw error
  }
}
