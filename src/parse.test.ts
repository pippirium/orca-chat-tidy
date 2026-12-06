import { assert, test } from 'orca/testing'
import { ParseError, parseChatTree, parseHiddenRecord, parseItemPage, parseSelectedChats } from './parse.ts'

const row = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  chatId: 'chat-1',
  title: 'Fix the build',
  origin: 'side',
  live: 'idle',
  lastActiveAt: 1796280818897,
  unread: true,
  closed: false,
  tab: false,
  runningTotal: 0,
  ...overrides
})

const tree = (chats: unknown[]): unknown => ({ id: 'local', ok: true, result: { chats, workspaceChats: {} } })

test('reads the record 0.1.0 stored, with its marks, as hiddenAt only', () => {
  const stored = {
    a: { hiddenAt: 1796281412664, mark: 'done' },
    b: { hiddenAt: 1796281412665, mark: 'close' },
    c: { hiddenAt: 1796281412666 },
    bad: { mark: 'done' },
    worse: 'x'
  }
  assert.deepEqual(parseHiddenRecord(stored), {
    a: { hiddenAt: 1796281412664 },
    b: { hiddenAt: 1796281412665 },
    c: { hiddenAt: 1796281412666 }
  })
  assert.deepEqual(parseHiddenRecord(undefined), {})
})

test('reads a chatTree row into a chat without items', () => {
  assert.deepEqual(parseChatTree(tree([row({ runningTotal: 2, tab: true, unread: false })]), 'fable'), [
    {
      bot: 'fable',
      sessionId: 'chat-1',
      title: 'Fix the build',
      origin: 'side',
      isClosed: false,
      tabVisible: true,
      live: 'idle',
      runningWorkers: 2,
      unread: false,
      lastActivityAt: 1796280818897
    }
  ])
})

test('reads a live value Orca did not name, or none, as unknown', () => {
  const chats = parseChatTree(tree([row({ live: 'thinking' }), row({ chatId: 'chat-2', live: undefined }), row({ chatId: 'chat-3', live: 'needs-you' })]), 'fable')
  assert.deepEqual(
    chats.map(({ live }) => live),
    ['unknown', 'unknown', 'needs-you']
  )
})

test('leaves out the placeholder row Orca adds for a missing Home Chat', () => {
  const placeholder = { chatId: '', title: 'Home Chat', origin: 'home', live: 'idle', lastActiveAt: 0, unread: false, closed: false, tab: false, runningTotal: 0 }
  assert.deepEqual(parseChatTree(tree([placeholder, row()]), 'fable').map(({ sessionId }) => sessionId), ['chat-1'])
})

test('refuses a chatTree it cannot read, so the sweep changes nothing', () => {
  const isParseError = (error: unknown): boolean => error instanceof ParseError
  assert.throws(() => parseChatTree(tree([row({ tab: undefined })]), 'fable'), isParseError)
  assert.throws(() => parseChatTree(tree([row({ runningTotal: -1 })]), 'fable'), isParseError)
  assert.throws(() => parseChatTree({ ok: false, error: { code: 'bot_not_found', message: 'no bot' } }, 'fable'), /bot_not_found/)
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

const chatTab = (sessionId: string, isActive: boolean): Record<string, unknown> => ({
  type: 'agent-session',
  id: `agent-session:${sessionId}`,
  title: sessionId,
  sessionId,
  agent: 'claude',
  isActive
})

const terminalTab = (id: string, isActive: boolean): Record<string, unknown> => ({
  type: 'terminal',
  id: `${id}::leaf`,
  parentTabId: id,
  title: 'zsh',
  isActive
})

const group = (id: string, activeTabId: string | null): Record<string, unknown> => ({
  id,
  activeTabId,
  tabOrder: [],
  recentTabIds: []
})

const listAll = (snapshots: unknown[]): unknown => ({ id: 'local', ok: true, result: { snapshots } })

const selected = (json: unknown): string[] => [...parseSelectedChats(json)].sort()

test('reads the selected chat of each workspace, as in the sample Orca 1.4.284 returned', () => {
  const json = listAll([
    { worktree: 'folder:a', tabs: [chatTab('home-a', true)], tabGroups: [group('g1', 'agent-session:home-a')] },
    {
      worktree: 'folder:b',
      tabs: [chatTab('b1', false), chatTab('b2', true), chatTab('b3', false)],
      tabGroups: [group('g2', 'agent-session:b2')]
    },
    { worktree: 'repo::/x', tabs: [terminalTab('t1', true)], tabGroups: [group('g3', 't1')] },
    { worktree: 'global-floating-terminal', tabs: [], tabGroups: [] },
    { worktree: 'repo::/empty', tabs: [] }
  ])
  assert.deepEqual(selected(json), ['b2', 'home-a'])
})

test('counts one selected chat per tab group, so two groups give two', () => {
  // Orca marks isActive only on the focused group's tab; the other group names its tab in activeTabId.
  const json = listAll([
    {
      worktree: 'folder:split',
      tabs: [chatTab('left', true), chatTab('right', false), chatTab('behind', false)],
      tabGroups: [group('g1', 'agent-session:left'), group('g2', 'agent-session:right')]
    }
  ])
  assert.deepEqual(selected(json), ['left', 'right'])
})

test('counts a chat when either isActive or its group says it is selected', () => {
  const json = listAll([
    {
      worktree: 'folder:a',
      tabs: [chatTab('flagged', true), chatTab('named', false)],
      tabGroups: [group('g1', 'agent-session:named'), group('g2', null)]
    }
  ])
  assert.deepEqual(selected(json), ['flagged', 'named'])
})

test('refuses a tab list it cannot read, so the sweep changes nothing', () => {
  const isParseError = (error: unknown): boolean => error instanceof ParseError
  const one = (tab: unknown, groups: unknown = [group('g1', null)]): unknown =>
    listAll([{ worktree: 'folder:a', tabs: [tab], tabGroups: groups }])
  assert.throws(() => parseSelectedChats({ id: 'local', ok: true, result: {} }), isParseError)
  assert.throws(() => parseSelectedChats(listAll([{ worktree: 'folder:a', tabGroups: [] }])), isParseError)
  assert.throws(() => parseSelectedChats(listAll([{ worktree: 'folder:a', tabs: [], tabGroups: {} }])), isParseError)
  assert.throws(() => parseSelectedChats(one({ ...chatTab('a', true), isActive: undefined })), isParseError)
  assert.throws(() => parseSelectedChats(one({ ...chatTab('a', true), sessionId: '' })), isParseError)
  assert.throws(() => parseSelectedChats(one(chatTab('a', false), [group('g1', '')])), isParseError)
  assert.throws(() => parseSelectedChats(one(chatTab('a', false), [{ id: 'g1', activeTabId: 7 }])), isParseError)
  assert.throws(
    () => parseSelectedChats({ ok: false, error: { code: 'method_not_found', message: 'session.tabs.listAll' } }),
    /method_not_found/
  )
})
