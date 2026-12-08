// The only code that talks to Orca outside the plugin host API. It only reads, and only through
// the supported `orca` CLI: `bot list`, `bot chats`, `bot item list` and `agent list`. Nothing here
// changes Orca.
import { execFile } from 'node:child_process'
import {
  itemCountsByChat,
  parseBotChats,
  parseBots,
  parseItemPage,
  parseOpenChats,
  type Item,
  type ItemCounts
} from './parse.ts'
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

/** Every chat of every local bot, with whether it is open, what its agent is doing, and its item
 *  counts. Throws if any read fails, so a sweep never judges from a partial view. The open chats
 *  are read last, so they are as fresh as they can be. */
export async function readChats(run: RunCli): Promise<Chat[]> {
  const bots = parseBots(await run(['bot', 'list', '--json']))
  const perBot = await Promise.all(
    bots.map(async (bot) => {
      const [chats, items] = await Promise.all([
        run(['bot', 'chats', '--bot', bot.name, '--json']).then((json) => parseBotChats(json, bot.name)),
        readItems(run, bot.name)
      ])
      return { chats, items }
    })
  )
  const open = parseOpenChats(await run(['agent', 'list', '--json']))
  const counts = itemCountsByChat(perBot.flatMap(({ items }) => items))
  return perBot.flatMap(({ chats }) =>
    chats.map((chat): Chat => {
      const agent = open.get(chat.sessionId)
      return {
        ...chat,
        isOpen: agent !== undefined,
        live: agent?.live ?? 'unknown',
        // The later of the two, so a turn the agent list has seen but the chat list has not yet
        // recorded still counts as activity.
        lastActivityAt: Math.max(chat.lastActivityAt, agent?.updatedAt ?? 0),
        ...(counts.get(chat.sessionId) ?? NO_ITEMS)
      }
    })
  )
}
