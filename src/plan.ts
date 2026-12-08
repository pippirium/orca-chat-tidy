import type { Chat, Settings, Verdict } from './types.ts'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

/** The idle time a chat with no open item needs: `waitMinutes` once it has items, all closed;
 *  `longWaitHours` for a chat that never had an item. */
const waitFor = (chat: Chat, settings: Settings): { ms: number; unitMs: number; unit: string; length: number; why: string } =>
  chat.closedItems > 0
    ? {
        ms: settings.waitMinutes * MINUTE_MS,
        unitMs: MINUTE_MS,
        unit: 'min',
        length: settings.waitMinutes,
        why: `${count(chat.closedItems, 'item')} all closed`
      }
    : {
        ms: settings.longWaitHours * HOUR_MS,
        unitMs: HOUR_MS,
        unit: 'h',
        length: settings.longWaitHours,
        why: 'no items'
      }

/** The owner's rule for a finished chat, clause by clause; a `keep` names the first that fails. */
const verdictFor = (chat: Chat, excludedBots: ReadonlySet<string>, settings: Settings, now: number): Verdict => {
  const { sessionId } = chat
  const keep = (reason: string): Verdict => ({ kind: 'keep', sessionId, reason })
  if (chat.isHome) return keep('Home Chat')
  if (chat.isClosed) return keep('Orca lists it as closed')
  if (excludedBots.has(chat.bot)) return keep(`bot ${chat.bot} is excluded`)
  if (chat.live !== 'idle') return keep(`agent is ${chat.live}`)
  if (chat.openItems > 0) return keep(count(chat.openItems, 'open item'))
  const wait = waitFor(chat, settings)
  const idleMs = now - chat.lastActivityAt
  const idle = `idle ${Math.floor(idleMs / wait.unitMs)} ${wait.unit}`
  return idleMs >= wait.ms
    ? { kind: 'finished', sessionId, reason: `${wait.why}, ${idle} >= ${wait.length} ${wait.unit}` }
    : keep(`${wait.why}, ${idle} < ${wait.length} ${wait.unit}`)
}

/** A verdict for each open chat. A chat Orca does not list as open has no row to close, so it gets
 *  none. */
export function review(chats: readonly Chat[], settings: Settings, now: number): Verdict[] {
  if (!settings.enabled) return []
  const excludedBots = new Set(settings.excludedBots)
  return chats.filter((chat) => chat.isOpen).map((chat) => verdictFor(chat, excludedBots, settings, now))
}
