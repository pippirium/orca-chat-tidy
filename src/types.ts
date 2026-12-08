/** What the chat's agent is doing, from `orca agent list`: `done` reads as idle, `working` as
 *  replying, `blocked` and `waiting` as needs-you. Any other value reads as `unknown`. */
export type Live = 'idle' | 'replying' | 'needs-you' | 'unknown'

export type Chat = {
  bot: string
  sessionId: string
  title: string | null
  /** The bot's Home Chat, from `orca bot chats`. */
  isHome: boolean
  /** Orca lists the chat as closed, from `orca bot chats`. */
  isClosed: boolean
  /** The chat is open in Orca: `orca agent list` lists it. A chat it does not list has no row to close. */
  isOpen: boolean
  live: Live
  lastActivityAt: number
  /** Items in any status other than done or canceled. */
  openItems: number
  /** Items that are done or canceled. */
  closedItems: number
}

export type Settings = {
  enabled: boolean
  waitMinutes: number
  longWaitHours: number
  excludedBots: string[]
  sweepSeconds: number
}

/** The judgement on one open chat: `finished` can be closed by hand; `keep` says why not. */
export type Verdict = { kind: 'finished' | 'keep'; sessionId: string; reason: string }
