/** What the chat's agent is doing, from `bots.chatTree`. Any other value reads as `unknown`. */
export type Live = 'idle' | 'replying' | 'needs-you' | 'unknown'

export type Chat = {
  bot: string
  sessionId: string
  title: string | null
  /** `home`, `side`, `automation`, `slack`, `github` or `linear` in Orca 1.4.284. */
  origin: string
  isClosed: boolean
  /** The chat's tab, and so its sidebar row, is showing. */
  tabVisible: boolean
  /** The chat's tab is the selected tab of a tab group, from `session.tabs.listAll`. */
  isSelected: boolean
  live: Live
  runningWorkers: number
  unread: boolean
  lastActivityAt: number
  /** Items in any status other than done or canceled. */
  openItems: number
  /** Items that are done or canceled. */
  closedItems: number
}

/** The chats this plugin hid, by session id. The only state the plugin owns. */
export type HiddenRecord = Record<string, { hiddenAt: number }>

export type Settings = {
  enabled: boolean
  dryRun: boolean
  waitMinutes: number
  longWaitHours: number
  excludedBots: string[]
  sweepSeconds: number
}

export type Action =
  | { kind: 'hide'; sessionId: string; reason: string }
  | { kind: 'reveal'; sessionId: string; reason: string }
  | { kind: 'forget'; sessionId: string }
