import { assert, test } from 'orca/testing'
import { ParseError, parseBotChats, parseItemPage, parseOpenChats } from './parse.ts'

const ok = (result: unknown): unknown => ({ id: 'local', ok: true, result })
const isParseError = (error: unknown): boolean => error instanceof ParseError

/** A row of `orca bot chats --json`, as Orca 1.4.281 prints it. */
const chatRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'chat-1',
  title: 'Fix the build',
  lastActivityAt: 1796280818897,
  lastAsked: 'Fix the build',
  lastSaid: 'Fixed.',
  home: false,
  self: false,
  closed: false,
  ...overrides
})

test('reads a bot chats row: id, title, Home Chat, closed and last activity', () => {
  const json = ok({ bot: 'opus', chats: [chatRow(), chatRow({ id: 'home', title: 'Home', home: true }), chatRow({ id: 'old', closed: true, reason: 'ended' })] })
  assert.deepEqual(parseBotChats(json, 'opus'), [
    { bot: 'opus', sessionId: 'chat-1', title: 'Fix the build', isHome: false, isClosed: false, lastActivityAt: 1796280818897 },
    { bot: 'opus', sessionId: 'home', title: 'Home', isHome: true, isClosed: false, lastActivityAt: 1796280818897 },
    { bot: 'opus', sessionId: 'old', title: 'Fix the build', isHome: false, isClosed: true, lastActivityAt: 1796280818897 }
  ])
})

test('reads a missing title as null and a missing home or closed flag as false', () => {
  const { title, home, closed, ...bare } = chatRow()
  assert.deepEqual(parseBotChats(ok({ chats: [bare] }), 'opus'), [
    { bot: 'opus', sessionId: 'chat-1', title: null, isHome: false, isClosed: false, lastActivityAt: 1796280818897 }
  ])
})

test('refuses a bot chats list it cannot read, so the sweep judges nothing', () => {
  assert.throws(() => parseBotChats(ok({}), 'opus'), isParseError)
  assert.throws(() => parseBotChats(ok({ chats: [chatRow({ id: '' })] }), 'opus'), isParseError)
  assert.throws(() => parseBotChats(ok({ chats: [chatRow({ title: 7 })] }), 'opus'), isParseError)
  assert.throws(() => parseBotChats(ok({ chats: [chatRow({ home: 'yes' })] }), 'opus'), isParseError)
  assert.throws(() => parseBotChats(ok({ chats: [chatRow({ lastActivityAt: 0 })] }), 'opus'), isParseError)
  assert.throws(() => parseBotChats({ ok: false, error: { code: 'bot_not_found', message: 'opus' } }, 'opus'), /bot_not_found/)
})

/** A row of `orca agent list --json`, as Orca 1.4.281 prints it. */
const agentRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  orcaSessionId: 'chat-1',
  kind: 'chat',
  agent: 'claude',
  state: 'done',
  worktreeId: 'folder:a',
  workspace: 'opus',
  hostId: 'local',
  paneKey: 'structured-agent-session-chat-1',
  title: 'Fix the build',
  lastAssistantMessage: 'Fixed.',
  updatedAt: 1796280900000,
  ...overrides
})

const openChats = (agents: unknown[]): Record<string, unknown> =>
  Object.fromEntries(parseOpenChats(ok({ agents, truncated: false })))

test('reads the open chats of the agent list, and what each agent is doing', () => {
  const agents = [
    agentRow({ orcaSessionId: 'done', state: 'done' }),
    agentRow({ orcaSessionId: 'working', state: 'working' }),
    agentRow({ orcaSessionId: 'blocked', state: 'blocked' }),
    agentRow({ orcaSessionId: 'waiting', state: 'waiting', updatedAt: null }),
    agentRow({ orcaSessionId: 'new', state: 'some-new-state' })
  ]
  assert.deepEqual(openChats(agents), {
    done: { live: 'idle', updatedAt: 1796280900000 },
    working: { live: 'replying', updatedAt: 1796280900000 },
    blocked: { live: 'needs-you', updatedAt: 1796280900000 },
    waiting: { live: 'needs-you', updatedAt: null },
    new: { live: 'unknown', updatedAt: 1796280900000 }
  })
})

test('leaves out terminal agents and agents with no session id yet', () => {
  const agents = [
    agentRow({ orcaSessionId: 't1', kind: 'terminal' }),
    agentRow({ orcaSessionId: null }),
    agentRow({ orcaSessionId: 'chat-1' })
  ]
  assert.deepEqual(Object.keys(openChats(agents)), ['chat-1'])
})

test('refuses an agent list it cannot read, so the sweep judges nothing', () => {
  assert.throws(() => parseOpenChats(ok({})), isParseError)
  assert.throws(() => openChats([agentRow({ orcaSessionId: '' })]), isParseError)
  assert.throws(() => openChats([agentRow({ updatedAt: -1 })]), isParseError)
  assert.throws(() => parseOpenChats({ ok: false, error: { code: 'runtime_unavailable', message: 'Orca is not running' } }), /runtime_unavailable/)
})

test('reads an item page: done and canceled are closed, every other status is open', () => {
  const item = (uid: string, status: string, chat: unknown) => ({ uid, status, chat })
  const page = parseItemPage(
    {
      ok: true,
      result: {
        items: [
          item('1', 'done', { id: 'a', kind: 'chat' }),
          item('2', 'canceled', { id: 'a', kind: 'chat' }),
          item('3', 'waiting', { id: 'b', kind: 'chat' }),
          item('4', 'needs_you', { id: 'home', kind: 'home' }),
          item('5', 'some-new-status', null)
        ],
        counts: { done: 40, canceled: 1, waiting: 1, needs_you: 1, 'some-new-status': 1 },
        nextCursor: '1795504200580:12'
      }
    },
    'opus'
  )
  assert.deepEqual(page, {
    items: [
      { uid: '1', chatId: 'a', open: false },
      { uid: '2', chatId: 'a', open: false },
      { uid: '3', chatId: 'b', open: true },
      { uid: '4', chatId: 'home', open: true },
      { uid: '5', chatId: null, open: true }
    ],
    total: 44,
    nextCursor: '1795504200580:12'
  })
})
