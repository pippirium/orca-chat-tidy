// The boundary: everything read from the orca CLI and the settings arrives as `unknown` and leaves
// here typed, or throws a ParseError that says what was wrong.
import type { Live, Settings } from './types.ts'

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

/** A flag Orca leaves out when it is false. */
const optionalBooleanOf = (value: unknown, what: string): boolean =>
  value === undefined ? false : booleanOf(value, what)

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

/** The `result` of a `--json` CLI envelope, or the error it carries. */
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

export type BotChat = {
  bot: string
  sessionId: string
  title: string | null
  isHome: boolean
  isClosed: boolean
  lastActivityAt: number
}

/** `orca bot chats --bot <bot> --json` → the bot's chats. */
export function parseBotChats(json: unknown, bot: string): BotChat[] {
  const command = `orca bot chats --bot ${bot}`
  const result = fieldsOf(cliResult(json, command), command)
  return arrayOf(result.chats, `${command} chats`).map((entry, index): BotChat => {
    const where = `${command} chats[${index}]`
    const chat = fieldsOf(entry, where)
    if (chat.title !== null && chat.title !== undefined && typeof chat.title !== 'string') {
      throw new ParseError(`${where}.title: expected a string or null`)
    }
    return {
      bot,
      sessionId: stringOf(chat.id, `${where}.id`),
      title: typeof chat.title === 'string' ? chat.title : null,
      isHome: optionalBooleanOf(chat.home, `${where}.home`),
      isClosed: optionalBooleanOf(chat.closed, `${where}.closed`),
      lastActivityAt: timeOf(chat.lastActivityAt, `${where}.lastActivityAt`)
    }
  })
}

const LIVE_BY_STATE: Readonly<Record<string, Live>> = {
  done: 'idle',
  working: 'replying',
  blocked: 'needs-you',
  waiting: 'needs-you'
}

const liveOf = (state: unknown): Live => (typeof state === 'string' ? (LIVE_BY_STATE[state] ?? 'unknown') : 'unknown')

export type OpenChat = { live: Live; updatedAt: number | null }

/** `orca agent list --json` → the open chats by session id, with what each agent is doing. Terminal
 *  agents, and agents that have not reported a session id yet, are left out. */
export function parseOpenChats(json: unknown): Map<string, OpenChat> {
  const command = 'orca agent list'
  const result = fieldsOf(cliResult(json, command), command)
  const open = new Map<string, OpenChat>()
  arrayOf(result.agents, `${command} agents`).forEach((entry, index) => {
    const where = `${command} agents[${index}]`
    const agent = fieldsOf(entry, where)
    if (agent.kind !== 'chat') return
    if (agent.orcaSessionId === null || agent.orcaSessionId === undefined) return
    const sessionId = stringOf(agent.orcaSessionId, `${where}.orcaSessionId`)
    const updatedAt =
      agent.updatedAt === null || agent.updatedAt === undefined ? null : timeOf(agent.updatedAt, `${where}.updatedAt`)
    open.set(sessionId, { live: liveOf(agent.state), updatedAt })
  })
  return open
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
    waitMinutes: integerOr(fields.waitMinutes, DEFAULT_SETTINGS.waitMinutes, 0),
    longWaitHours: integerOr(fields.longWaitHours, DEFAULT_SETTINGS.longWaitHours, 0),
    excludedBots: typeof fields.excludedBots === 'string' ? parseBotList(fields.excludedBots) : [],
    sweepSeconds: integerOr(fields.sweepSeconds, DEFAULT_SETTINGS.sweepSeconds, MIN_SWEEP_SECONDS)
  }
}
