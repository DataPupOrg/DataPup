import { execFileSync } from 'child_process'
import { createCipheriv, createHash, randomBytes } from 'crypto'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { DuckDBInstance } from '@duckdb/node-api'
import Database from 'better-sqlite3'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import packageJson from '../package.json'

const APP_PATHS: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ['mac-arm64', 'mac'].map((dir) => `${dir}/DataPup.app/Contents/MacOS/DataPup`),
  linux: ['linux-unpacked/data-pup'],
  win32: ['win-unpacked/DataPup.exe']
}

const PASSWORD = 'correct horse: ✓'

let folder: string
let app: ElectronApplication | undefined

// An installed app to test instead of the one in dist
const INSTALLED_APP = process.env.DATAPUP_APP

function findApp(): string {
  if (INSTALLED_APP) return INSTALLED_APP
  const paths = (APP_PATHS[process.platform] ?? []).map((path) =>
    resolve(__dirname, '../dist', path)
  )
  const found = paths.find((path) => existsSync(path))
  if (!found) throw new Error('No packaged app in dist. Run "npm run dist" first.')
  return found
}

async function start(userData: string): Promise<Page> {
  const args = [`--user-data-dir=${userData}`]
  // Ubuntu only lets installed apps use the sandbox.
  if (process.platform === 'linux' && !INSTALLED_APP) args.push('--no-sandbox')
  app = await _electron.launch({ executablePath: findApp(), args })
  return app.firstWindow()
}

async function stop() {
  await app?.close()
  app = undefined
}

/** Encrypts the way releases up to v0.0.2-alpha did. */
function encryptLegacy(text: string, userData: string): string {
  const key = createHash('sha256').update(`${userData}-data-pup-1.0.0`).digest('hex').slice(0, 32)
  const iv = randomBytes(16)
  const cipher = createCipheriv('aes-256-cbc', key, iv)
  return `${iv.toString('hex')}:${cipher.update(text, 'utf8', 'hex')}${cipher.final('hex')}`
}

/** Runs in the main process and stands in for the Claude API. One model is always busy. */
function answerAsClaude(_electron: unknown, busyModel: string) {
  globalThis.fetch = async (_url, init) => {
    const { model } = JSON.parse(String(init?.body))
    if (model === busyModel) {
      const error = { type: 'overloaded_error', message: 'Overloaded' }
      return Response.json({ type: 'error', error }, { status: 529 })
    }
    const text = `Counted by ${model}.`
    const usage = { input_tokens: 1, output_tokens: 1 }
    const message = { id: 'm', type: 'message', role: 'assistant', model, content: [], usage }
    const events = [
      { type: 'message_start', message },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage },
      { type: 'message_stop' }
    ]
    const body = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    return new Response(body.join(''), { headers: { 'content-type': 'text/event-stream' } })
  }
}

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

beforeAll(async () => {
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'datapup-')))

  const sqlite = new Database(join(folder, 'shop.db'))
  sqlite.exec("CREATE TABLE treats (name TEXT); INSERT INTO treats VALUES ('bone'), ('ball')")
  sqlite.close()

  const duckdb = await DuckDBInstance.create(join(folder, 'shop.duckdb'))
  const connection = await duckdb.connect()
  await connection.run("CREATE TABLE treats AS SELECT unnest(['bone', 'ball', 'stick']) AS name")
  connection.closeSync()
  duckdb.closeSync()
})

afterEach(stop)

afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

describe('packaged app', () => {
  it('opens on the start screen with the right name and version', async () => {
    const page = await start(join(folder, 'first-launch'))

    await page.getByText('New connection').waitFor()
    expect(await app!.evaluate(({ app }) => [app.getName(), app.getVersion()])).toEqual([
      'DataPup',
      packageJson.version
    ])
  })

  it.each([
    ['sqlite', 'shop.db', 2],
    ['duckdb', 'shop.duckdb', 3]
  ])('queries a %s file', async (type, file, rows) => {
    const page = await start(join(folder, type))

    const result = await page.evaluate(
      async (config) => {
        const { api } = window as any
        const connected = await api.database.connect(config)
        if (!connected.success) return connected
        return api.database.query(connected.connectionId, 'SELECT name FROM treats')
      },
      { type, host: '', port: 0, username: '', password: '', database: join(folder, file) }
    )

    expect(result).toMatchObject({ success: true })
    expect(result.data).toHaveLength(rows)
  })

  it('keeps connections, passwords and API keys saved by v0.0.2-alpha', async () => {
    const profile = join(folder, 'upgrade')
    await start(profile)
    const userData = await app!.evaluate(({ app }) => app.getPath('userData'))
    await stop()

    const connectionsFile = join(userData, 'connections.json')
    const keysFile = join(userData, 'generic-storage.json')
    const saved = {
      id: 'conn_1',
      name: 'Old shop',
      type: 'sqlite',
      host: '',
      port: 0,
      database: join(folder, 'shop.db'),
      username: '',
      createdAt: '2025-08-13T06:02:20.000Z'
    }
    const encryptedPassword = encryptLegacy(PASSWORD, userData)
    writeFileSync(connectionsFile, JSON.stringify([{ ...saved, encryptedPassword }]))
    writeFileSync(
      keysFile,
      JSON.stringify({ 'ai-api-key-claude': encryptLegacy('old-key', userData) })
    )

    const page = await start(profile)
    await page.getByText('Old shop').click()
    await page.getByRole('button', { name: 'Disconnect' }).waitFor()

    expect(
      await page.evaluate(() => (window as any).api.secureStorage.has('ai-api-key-claude'))
    ).toBe(true)
    const [connection] = readJson(connectionsFile)
    expect(connection).toMatchObject(saved)

    // Linux without a keyring falls back to a key in the profile, which unit tests cover.
    const usesKeychain = await page.evaluate(() => (window as any).api.secureStorage.hasKeychain())
    if (process.platform !== 'linux') expect(usesKeychain).toBe(true)
    expect(connection.encryptedPassword).toMatch(usesKeychain ? /^safe:/ : /^local:/)
    if (usesKeychain) {
      const password = await app!.evaluate(
        ({ safeStorage }, value) => safeStorage.decryptString(Buffer.from(value, 'base64')),
        connection.encryptedPassword.slice('safe:'.length)
      )
      expect(password).toBe(PASSWORD)
    }
  })

  it('answers in the chat, also after changing a busy model', async () => {
    const page = await start(join(folder, 'chat'))
    await app!.evaluate(answerAsClaude, 'claude-sonnet-5-6')
    await page.evaluate(
      async (database) => {
        const { api, localStorage } = window as any
        localStorage.setItem('datapup-ai-provider', 'claude')
        await api.secureStorage.set('ai-api-key-claude', 'key')
        const config = { type: 'sqlite', host: '', port: 0, username: '', password: '', database }
        const { connectionId } = await api.database.connect({ ...config, label: 'Shop' })
        await api.database.disconnect(connectionId)
      },
      join(folder, 'shop.db')
    )
    await page.reload()

    await page.getByText('Shop', { exact: true }).click()
    const question = page.getByLabel('Ask about your data')
    await question.fill('How many treats are there?')
    await question.press('Enter')
    const tryAgain = page.getByRole('button', { name: 'Try again' })
    await tryAgain.waitFor()

    await page.getByLabel('Model', { exact: true }).click()
    await page.getByRole('option', { name: 'Claude Haiku 5.5' }).click()
    await tryAgain.click()

    await page.getByText('Counted by claude-haiku-5-5.').waitFor()
  })

  it('tells the user about a newer version until they hide it', async () => {
    const page = await start(join(folder, 'update'))
    await page.getByText('New connection').waitFor()
    await app!.evaluate(() => {
      const release = { tag_name: 'v99.0.0', html_url: 'https://example.com/', assets: [] }
      globalThis.fetch = async () => Response.json(release)
    })
    const notice = page.getByText('DataPup 99.0.0 is out')

    await page.reload()
    await notice.waitFor()
    await page.getByRole('button', { name: 'Hide until the next version' }).click()
    await notice.waitFor({ state: 'detached' })

    // The check after a reload finds the same version, which stays hidden.
    await page.reload()
    await page.getByText(`DataPup ${packageJson.version}`).waitFor()
    await page.waitForTimeout(1000)
    expect(await notice.count()).toBe(0)

    const checkNow = async () => {
      await page.getByRole('button', { name: `DataPup ${packageJson.version}` }).click()
      await page.getByRole('menuitem', { name: 'Check for updates now' }).click()
    }

    await checkNow()
    await notice.waitFor()

    await app!.evaluate(() => {
      globalThis.fetch = async () => new Response('', { status: 503 })
    })
    await checkNow()
    await page.getByText("I couldn't check for updates").waitFor()
  })

  // Replaces the DataPup keychain entry and leaves a prompt open, so it only runs in CI.
  it.runIf(process.platform === 'darwin' && process.env.CI)(
    'stays usable while macOS asks for access to the keychain',
    async () => {
      const entry = ['-s', 'data-pup Safe Storage']
      const details = execFileSync('security', ['find-generic-password', ...entry]).toString()
      const account = /"acct"<blob>="(.*)"/.exec(details)![1]
      execFileSync('security', ['delete-generic-password', ...entry])
      execFileSync('security', ['add-generic-password', ...entry, '-a', account, '-w', 'a2V5'])

      const page = await start(join(folder, 'keychain-prompt'))
      const outcome = await page.evaluate(async () => {
        const { api } = window as any
        const wait = (ms: number) => new Promise((done) => setTimeout(() => done('waiting'), ms))
        const saving = api.secureStorage.set('ai-api-key-claude', 'key').then(() => 'saved')
        await wait(3000)
        const listing = api.connections.getAll().then(() => 'listed')
        return Promise.all([Promise.race([saving, wait(0)]), Promise.race([listing, wait(5000)])])
      })

      // The app cannot quit by itself until someone answers the prompt.
      app!.process().kill('SIGKILL')
      app = undefined

      expect(outcome).toEqual(['waiting', 'listed'])
    }
  )
})
