// The boundary: everything read from the orca CLI, the runtime, settings and storage arrives as
// `unknown` and leaves here typed, or throws a ParseError that says what was wrong.
import type { Chat, HiddenRecord, Live, Settings } from './types.ts'

export class ParseError extends Error {
  override name = 'ParseError'
}

type Fields = Record<string, unknown>

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const fieldsOf = (value: unknown, what: string): Fields => {
  if (!isFields(value)) throw new ParseError(`${what}: expected an object`)
  return value
}

const arrayOf = (value: unknown, what: string): unknown[] => {
  if (!Array.isArray(value)) throw new ParseError(`${what}: expected an array`)
  return value
}

const stringOf = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value.length === 0) throw new ParseError(`${what}: expected a non-empty string`)
  return value
}

const booleanOf = (value: unknown, what: string): boolean => {
  if (typeof value !== 'boolean') throw new ParseError(`${what}: expected a boolean`)
  return value
}

const countOf = (value: unknown, what: string): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ParseError(`${what}: expected a whole number >= 0`)
  }
  return value
}

const timeOf = (value: unknown, what: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ParseError(`${what}: expected a positive timestamp`)
  }
  return value
}

/** The `result` of a `--json` CLI envelope or a runtime call, or the error it carries. */
export function cliResult(json: unknown, command: string): unknown {
  const envelope = fieldsOf(json, command)
  if (envelope.ok === true) return envelope.result
  const error = isFields(envelope.error) ? envelope.error : {}
  const code = typeof error.code === 'string' ? error.code : 'unknown_error'
  const message = typeof error.message === 'string' ? error.message : 'no message'
  throw new ParseError(`${command} failed: ${code}: ${message}`)
}

export type Bot = { id: string; name: string }

/** `orca bot list --json` → each bot's id and name. */
export function parseBots(json: unknown): Bot[] {
  const command = 'orca bot list'
  const result = fieldsOf(cliResult(json, command), command)
  return arrayOf(result.bots, `${command} bots`).map((entry, index) => {
    const bot = fieldsOf(entry, `${command} bots[${index}]`)
    return { id: stringOf(bot.id, `${command} bots[${index}].id`), name: stringOf(bot.name, `${command} bots[${index}].name`) }
  })
}

const LIVE: ReadonlySet<string> = new Set(['idle', 'replying', 'needs-you'])

const liveOf = (value: unknown): Live => (typeof value === 'string' && LIVE.has(value) ? (value as Live) : 'unknown')

export type ChatRow = Omit<Chat, 'openItems' | 'closedItems' | 'isSelected'>

/** `bots.chatTree { botId }` → the bot's chats without their items. Orca puts a placeholder row with
 *  an empty id in place of a missing Home Chat; it is not a chat, so it is left out. */
export function parseChatTree(json: unknown, bot: string): ChatRow[] {
  const command = `bots.chatTree for ${bot}`
  const result = fieldsOf(cliResult(json, command), command)
  return arrayOf(result.chats, `${command} chats`).flatMap((entry, index): ChatRow[] => {
    const where = `${command} chats[${index}]`
    const chat = fieldsOf(entry, where)
    if (chat.chatId === '') return []
    if (chat.title !== null && chat.title !== undefined && typeof chat.title !== 'string') {
      throw new ParseError(`${where}.title: expected a string or null`)
    }
    return [
      {
        bot,
        sessionId: stringOf(chat.chatId, `${where}.chatId`),
        title: typeof chat.title === 'string' ? chat.title : null,
        origin: stringOf(chat.origin, `${where}.origin`),
        isClosed: booleanOf(chat.closed, `${where}.closed`),
        tabVisible: booleanOf(chat.tab, `${where}.tab`),
        live: liveOf(chat.live),
        runningWorkers: countOf(chat.runningTotal, `${where}.runningTotal`),
        unread: booleanOf(chat.unread, `${where}.unread`),
        lastActivityAt: timeOf(chat.lastActiveAt, `${where}.lastActiveAt`)
      }
    ]
  })
}

const CHAT_TAB = 'agent-session'

/** `session.tabs.listAll {}` → the session ids of the chats whose tab is selected. There is one
 *  snapshot per workspace, and one selected tab per tab group, so a split workspace has several.
 *  A tab group names its selected tab in `activeTabId`; Orca sets a tab's `isActive` only for the
 *  selected tab of the workspace's focused group. A chat counts when either says so. Tabs other
 *  than chats are skipped. */
export function parseSelectedChats(json: unknown): ReadonlySet<string> {
  const command = 'session.tabs.listAll'
  const result = fieldsOf(cliResult(json, command), command)
  return new Set(
    arrayOf(result.snapshots, `${command} snapshots`).flatMap((entry, index) => {
      const where = `${command} snapshots[${index}]`
      const snapshot = fieldsOf(entry, where)
      // Orca leaves `tabGroups` out of a workspace with no tabs.
      const groups = snapshot.tabGroups === undefined ? [] : arrayOf(snapshot.tabGroups, `${where}.tabGroups`)
      const groupSelected = new Set(
        groups.flatMap((group, at) => {
          const { activeTabId } = fieldsOf(group, `${where}.tabGroups[${at}]`)
          if (activeTabId === null || activeTabId === undefined) return []
          return [stringOf(activeTabId, `${where}.tabGroups[${at}].activeTabId`)]
        })
      )
      return arrayOf(snapshot.tabs, `${where}.tabs`).flatMap((tabEntry, at) => {
        const tab = fieldsOf(tabEntry, `${where}.tabs[${at}]`)
        if (tab.type !== CHAT_TAB) return []
        const id = stringOf(tab.id, `${where}.tabs[${at}].id`)
        const sessionId = stringOf(tab.sessionId, `${where}.tabs[${at}].sessionId`)
        const isActive = booleanOf(tab.isActive, `${where}.tabs[${at}].isActive`)
        return isActive || groupSelected.has(id) ? [sessionId] : []
      })
    })
  )
}

/** Every status but these keeps an item open, including one this version does not know. */
const CLOSED_ITEM_STATUSES: ReadonlySet<string> = new Set(['done', 'canceled'])

export type Item = { uid: string; chatId: string | null; open: boolean }

export type ItemPage = {
  items: Item[]
  /** How many items the bot has in all, by the `counts` Orca prints with every page. */
  total: number
  nextCursor: string | null
}

/** One page of `orca bot item list --bot <bot> --all --json`. */
export function parseItemPage(json: unknown, bot: string): ItemPage {
  const command = `orca bot item list --bot ${bot}`
  const result = fieldsOf(cliResult(json, command), command)
  const items = arrayOf(result.items, `${command} items`).map((entry, index): Item => {
    const where = `${command} items[${index}]`
    const item = fieldsOf(entry, where)
    const status = stringOf(item.status, `${where}.status`)
    const chat = item.chat === null || item.chat === undefined ? null : fieldsOf(item.chat, `${where}.chat`)
    return {
      uid: stringOf(item.uid, `${where}.uid`),
      chatId: chat === null ? null : stringOf(chat.id, `${where}.chat.id`),
      open: !CLOSED_ITEM_STATUSES.has(status)
    }
  })
  const counts = fieldsOf(result.counts, `${command} counts`)
  const total = Object.entries(counts).reduce((sum, [status, count]) => sum + countOf(count, `${command} counts.${status}`), 0)
  const cursor = result.nextCursor
  if (cursor !== null && cursor !== undefined && typeof cursor !== 'string') {
    throw new ParseError(`${command} nextCursor: expected a string or null`)
  }
  return { items, total, nextCursor: typeof cursor === 'string' && cursor.length > 0 ? cursor : null }
}

export type ItemCounts = { openItems: number; closedItems: number }

/** Open and closed items by chat id. Items with no chat count for none. */
export function itemCountsByChat(items: readonly Item[]): Map<string, ItemCounts> {
  const counts = new Map<string, ItemCounts>()
  for (const { chatId, open } of items) {
    if (chatId === null) continue
    const { openItems, closedItems } = counts.get(chatId) ?? { openItems: 0, closedItems: 0 }
    counts.set(chatId, open ? { openItems: openItems + 1, closedItems } : { openItems, closedItems: closedItems + 1 })
  }
  return counts
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  dryRun: false,
  waitMinutes: 60,
  longWaitHours: 24,
  excludedBots: [],
  sweepSeconds: 120
}

const MIN_SWEEP_SECONDS = 30

const integerOr = (value: unknown, fallback: number, min: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.floor(value)) : fallback

/** A comma- or newline-separated list of bot names. */
export const parseBotList = (value: string): string[] =>
  value
    .split(/[,\n]/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0)

/** What `orca.settings.get()` returns → Settings. Orca's Settings already checks types and ranges;
 *  this keeps a missing or odd value from reaching `plan`. */
export function parseSettings(raw: unknown): Settings {
  const fields = isFields(raw) ? raw : {}
  return {
    enabled: typeof fields.enabled === 'boolean' ? fields.enabled : DEFAULT_SETTINGS.enabled,
    dryRun: typeof fields.dryRun === 'boolean' ? fields.dryRun : DEFAULT_SETTINGS.dryRun,
    waitMinutes: integerOr(fields.waitMinutes, DEFAULT_SETTINGS.waitMinutes, 0),
    longWaitHours: integerOr(fields.longWaitHours, DEFAULT_SETTINGS.longWaitHours, 0),
    excludedBots: typeof fields.excludedBots === 'string' ? parseBotList(fields.excludedBots) : [],
    sweepSeconds: integerOr(fields.sweepSeconds, DEFAULT_SETTINGS.sweepSeconds, MIN_SWEEP_SECONDS)
  }
}

/** The stored record → HiddenRecord. Version 0.1.0 also stored a `mark` per chat; it is dropped, so
 *  the chats 0.1.0 hid stay managed. Entries without a usable `hiddenAt` are dropped. */
export function parseHiddenRecord(raw: unknown): HiddenRecord {
  if (!isFields(raw)) return {}
  return Object.fromEntries(
    Object.entries(raw).flatMap(([sessionId, entry]) => {
      if (!isFields(entry)) return []
      const { hiddenAt } = entry
      return typeof hiddenAt === 'number' && Number.isFinite(hiddenAt) ? [[sessionId, { hiddenAt }]] : []
    })
  )
}
