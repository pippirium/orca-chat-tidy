// The only code that talks to Orca outside the plugin host API: reads through the supported `orca`
// CLI and the read-only internal RPCs `bots.chatTree` and `session.tabs.listAll`, and hide/show
// through two unsupported internal RPCs. The internal RPCs go through the CLI's own RuntimeClient.
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import {
  cliResult,
  itemCountsByChat,
  parseBots,
  parseChatTree,
  parseItemPage,
  parseSelectedChats,
  type Item,
  type ItemCounts
} from './parse.ts'
import type { OrcaInstall } from './orca-install.ts'
import type { Chat } from './types.ts'

export type RunCli = (args: readonly string[]) => Promise<unknown>

const CLI_TIMEOUT_MS = 60_000
const CLI_MAX_BUFFER = 32 * 1024 * 1024

const firstLine = (text: string): string => text.trim().split('\n')[0]?.slice(0, 300) ?? ''

/** Runs `orca <args>` (with `--json` among them) and resolves with its parsed stdout. A failing
 *  command still prints a JSON envelope; `cliResult` turns its error into a throw. */
export const cliRunner =
  (cliPath: string): RunCli =>
  (args) =>
    new Promise((resolve, reject) => {
      execFile(cliPath, [...args], { timeout: CLI_TIMEOUT_MS, maxBuffer: CLI_MAX_BUFFER }, (error, stdout, stderr) => {
        try {
          resolve(JSON.parse(stdout))
        } catch {
          const why = error ? error.message : 'stdout is not JSON'
          reject(new Error(`orca ${args.join(' ')}: ${why} ${firstLine(stderr)}`.trim()))
        }
      })
    })

/** A call into this Orca's runtime, made as the CLI makes it. Resolves with the call's envelope. */
export type RuntimeCall = (method: string, params: Record<string, unknown>) => Promise<unknown>

const RPC_TIMEOUT_MS = 60_000

/** Throws when this Orca's RuntimeClient cannot be loaded. */
export function loadRuntimeCall(install: OrcaInstall): RuntimeCall {
  const { runtimeClientPath } = install
  const loaded: unknown = createRequire(runtimeClientPath)(runtimeClientPath)
  const RuntimeClient =
    typeof loaded === 'object' && loaded !== null ? (loaded as { RuntimeClient?: unknown }).RuntimeClient : undefined
  if (typeof RuntimeClient !== 'function') throw new Error(`${runtimeClientPath} exports no RuntimeClient`)
  // Same arguments the Orca CLI uses for this machine's own Orca: default user data path, no
  // pairing code, no remote environment. The client reads its own connection; no token passes here.
  const client: unknown = Reflect.construct(RuntimeClient, [undefined, RPC_TIMEOUT_MS, null, null])
  const call = typeof client === 'object' && client !== null ? (client as { call?: unknown }).call : undefined
  if (typeof call !== 'function') throw new Error('RuntimeClient has no call method')
  return (method, params) => Promise.resolve(call.call(client, method, params))
}

const ITEMS_PER_PAGE = 100
const MAX_ITEM_PAGES = 100

/** Every item of one bot, open and closed, page by page. Throws when the items read do not add up
 *  to the count Orca prints, which happens when an item changes between two pages. */
async function readItems(run: RunCli, bot: string): Promise<Item[]> {
  const byUid = new Map<string, Item>()
  let cursor: string | null = null
  for (let page = 0; page < MAX_ITEM_PAGES; page += 1) {
    const after = cursor === null ? [] : ['--cursor', cursor]
    const args = ['bot', 'item', 'list', '--bot', bot, '--all', '--limit', String(ITEMS_PER_PAGE), ...after, '--json']
    const { items, total, nextCursor } = parseItemPage(await run(args), bot)
    for (const item of items) byUid.set(item.uid, item)
    if (nextCursor === null) {
      if (byUid.size !== total) {
        throw new Error(`orca bot item list --bot ${bot}: read ${byUid.size} items but Orca counts ${total}`)
      }
      return [...byUid.values()]
    }
    cursor = nextCursor
  }
  throw new Error(`orca bot item list --bot ${bot}: more than ${MAX_ITEM_PAGES} pages`)
}

const NO_ITEMS: ItemCounts = { openItems: 0, closedItems: 0 }

/** Every chat of every local bot, with its live state, item counts and whether its tab is
 *  selected. Throws if any read fails, so a sweep never plans from a partial view. The tabs are
 *  read last, so the selection is as fresh as it can be when the sweep acts on it. */
export async function readChats(run: RunCli, call: RuntimeCall): Promise<Chat[]> {
  const bots = parseBots(await run(['bot', 'list', '--json']))
  const perBot = await Promise.all(
    bots.map(async (bot) => {
      const [rows, items] = await Promise.all([
        call('bots.chatTree', { botId: bot.id }).then((json) => parseChatTree(json, bot.name)),
        readItems(run, bot.name)
      ])
      return { rows, items }
    })
  )
  const selected = parseSelectedChats(await call('session.tabs.listAll', {}))
  const counts = itemCountsByChat(perBot.flatMap(({ items }) => items))
  return perBot.flatMap(({ rows }) =>
    rows.map((row) => ({ ...row, isSelected: selected.has(row.sessionId), ...(counts.get(row.sessionId) ?? NO_ITEMS) }))
  )
}

export type SessionRpc = {
  /** Removes the chat's row from the sidebar. The chat keeps running and taking mail. */
  close(sessionId: string): Promise<void>
  /** Puts the chat's row back in the sidebar. */
  reveal(sessionId: string): Promise<void>
}

/** `agentSession.close` answers `{ ok: true }`; `agentSession.reveal` answers `{ ok: true, … }` or
 *  `{ ok: false, refusal: { code, message } }`. Anything else is a failure. */
const expectOk = (envelope: unknown, method: string): void => {
  const result = cliResult(envelope, method)
  if (typeof result === 'object' && result !== null && (result as { ok?: unknown }).ok === true) return
  const refusal =
    typeof result === 'object' && result !== null ? (result as { refusal?: unknown }).refusal : undefined
  throw new Error(`${method} refused: ${JSON.stringify(refusal ?? result)}`)
}

export const sessionRpc = (call: RuntimeCall): SessionRpc => ({
  close: async (sessionId) => expectOk(await call('agentSession.close', { sessionId }), 'agentSession.close'),
  reveal: async (sessionId) => expectOk(await call('agentSession.reveal', { sessionId }), 'agentSession.reveal')
})
