import type { Action, Chat, HiddenRecord, Settings } from './types.ts'

/** A chat with a visible tab that stays as it is this sweep, and why. */
export type Hold = { kind: 'hold'; sessionId: string; reason: string }
export type Verdict = Action | Hold

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

type Check = { finished: boolean; why: string }

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

/** The idle time a chat with no open item needs: `waitMinutes` once the owner has read it and it
 *  has items, all closed; `longWaitHours` for an unread chat or one that never had an item. */
const waitFor = (chat: Chat, settings: Settings): { ms: number; unitMs: number; unit: string; length: number; why: string } =>
  !chat.unread && chat.closedItems > 0
    ? {
        ms: settings.waitMinutes * MINUTE_MS,
        unitMs: MINUTE_MS,
        unit: 'min',
        length: settings.waitMinutes,
        why: `read, ${count(chat.closedItems, 'item')} all closed`
      }
    : {
        ms: settings.longWaitHours * HOUR_MS,
        unitMs: HOUR_MS,
        unit: 'h',
        length: settings.longWaitHours,
        why: chat.unread ? 'unread' : 'no items'
      }

/** The owner's rule for a finished chat, clause by clause; `why` names the first that fails. */
const check = (chat: Chat, excludedBots: ReadonlySet<string>, settings: Settings, now: number): Check => {
  const no = (why: string): Check => ({ finished: false, why })
  // First, so a chat the owner has open always says why it stays.
  if (chat.isSelected) return no('selected tab')
  if (chat.origin === 'home') return no('Home Chat')
  if (chat.isClosed) return no('Orca lists it as closed')
  if (excludedBots.has(chat.bot)) return no(`bot ${chat.bot} is excluded`)
  if (chat.live !== 'idle') return no(`agent is ${chat.live}`)
  if (chat.runningWorkers > 0) return no(`${count(chat.runningWorkers, 'worker')} running`)
  if (chat.openItems > 0) return no(count(chat.openItems, 'open item'))
  const wait = waitFor(chat, settings)
  const idleMs = now - chat.lastActivityAt
  const idle = `idle ${Math.floor(idleMs / wait.unitMs)} ${wait.unit}`
  return idleMs >= wait.ms
    ? { finished: true, why: `${wait.why}, ${idle} >= ${wait.length} ${wait.unit}` }
    : no(`${wait.why}, ${idle} < ${wait.length} ${wait.unit}`)
}

const hold = (sessionId: string, reason: string): Hold => ({ kind: 'hold', sessionId, reason })

const verdictFor = (
  chat: Chat,
  hidden: HiddenRecord,
  excludedBots: ReadonlySet<string>,
  settings: Settings,
  now: number
): Verdict | null => {
  const { sessionId } = chat
  const record = hidden[sessionId]
  if (record !== undefined && chat.isClosed) return { kind: 'forget', sessionId }
  const activeSinceHidden = record !== undefined && chat.lastActivityAt > record.hiddenAt
  if (!chat.tabVisible) {
    // Hidden by this plugin and active since: work resumed or a reply arrived. Hidden by anyone
    // else, or quiet since: leave it.
    return activeSinceHidden ? { kind: 'reveal', sessionId, reason: 'active since chat-tidy hid it' } : null
  }
  if (record !== undefined && !activeSinceHidden) return hold(sessionId, 'reopened after chat-tidy hid it, no activity since')
  const { finished, why } = check(chat, excludedBots, settings, now)
  if (!finished) return hold(sessionId, why)
  return { kind: 'hide', sessionId, reason: record === undefined ? `finished: ${why}` : `finished again: ${why}` }
}

/** Every decision for this sweep: an action or a hold for each chat with a visible tab, and the
 *  actions for chats this plugin hid. */
export function review(chats: readonly Chat[], hidden: HiddenRecord, settings: Settings, now: number): Verdict[] {
  if (!settings.enabled) return []
  const excludedBots = new Set(settings.excludedBots)
  const listed = new Set(chats.map((chat) => chat.sessionId))
  const forChats = chats.flatMap((chat) => verdictFor(chat, hidden, excludedBots, settings, now) ?? [])
  const gone = Object.keys(hidden)
    .filter((sessionId) => !listed.has(sessionId))
    .map((sessionId): Verdict => ({ kind: 'forget', sessionId }))
  return [...forChats, ...gone]
}

const isAction = (verdict: Verdict): verdict is Action => verdict.kind !== 'hold'

export function plan(chats: readonly Chat[], hidden: HiddenRecord, settings: Settings, now: number): Action[] {
  return review(chats, hidden, settings, now).filter(isAction)
}

/** The record after an action succeeded. */
export function recordAfter(hidden: HiddenRecord, action: Action, now: number): HiddenRecord {
  const { [action.sessionId]: _dropped, ...rest } = hidden
  return action.kind === 'hide' ? { ...rest, [action.sessionId]: { hiddenAt: now } } : rest
}
