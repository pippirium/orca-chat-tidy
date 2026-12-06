import { assert, test } from 'orca/testing'
import { readChats, type RunCli, type RuntimeCall, type SessionRpc } from './orca-edges.ts'
import { sweep } from './sweep.ts'

const ok = (result: unknown): unknown => ({ id: 'local', ok: true, result })

const BOTS = ok({ bots: [{ id: 'bot-f', name: 'fable' }, { id: 'bot-o', name: 'opus' }] })

const row = (chatId: string): Record<string, unknown> => ({
  chatId,
  title: chatId,
  origin: 'side',
  live: 'idle',
  lastActiveAt: 1796280818897,
  unread: false,
  closed: false,
  tab: true,
  runningTotal: 0
})

const TREES: Record<string, unknown> = {
  'bot-f': ok({ chats: [row('f1')] }),
  'bot-o': ok({ chats: [row('o1'), row('o2'), row('o3')] })
}

const item = (uid: string, status: string, chatId: string) => ({ uid, status, chat: { id: chatId, kind: 'chat' } })

/** opus has three items over two pages; fable has none. */
const ITEM_PAGES: Record<string, unknown> = {
  'fable|': ok({ items: [], counts: {} }),
  'opus|': ok({ items: [item('1', 'waiting', 'o1'), item('2', 'done', 'o1')], counts: { waiting: 1, done: 2 }, nextCursor: 'c1' }),
  'opus|c1': ok({ items: [item('3', 'done', 'o2')], counts: { waiting: 1, done: 2 }, nextCursor: null })
}

const flag = (args: readonly string[], name: string): string => {
  const index = args.indexOf(name)
  return index === -1 ? '' : (args[index + 1] ?? '')
}

const fakeCli =
  (pages: Record<string, unknown>, calls: string[]): RunCli =>
  async (args) => {
    calls.push(args.join(' '))
    if (args[0] === 'bot' && args[1] === 'list') return BOTS
    const page = pages[`${flag(args, '--bot')}|${flag(args, '--cursor')}`]
    if (page === undefined) throw new Error(`unexpected: orca ${args.join(' ')}`)
    return page
  }

/** fable's workspace has f1 selected; opus's is split in two groups, with o1 and o3 selected. */
const TABS = ok({
  snapshots: [
    {
      worktree: 'folder:fable',
      tabs: [{ type: 'agent-session', id: 'agent-session:f1', sessionId: 'f1', isActive: true }],
      tabGroups: [{ id: 'g-f', activeTabId: 'agent-session:f1' }]
    },
    {
      worktree: 'folder:opus',
      tabs: [
        { type: 'agent-session', id: 'agent-session:o1', sessionId: 'o1', isActive: true },
        { type: 'agent-session', id: 'agent-session:o2', sessionId: 'o2', isActive: false },
        { type: 'agent-session', id: 'agent-session:o3', sessionId: 'o3', isActive: false }
      ],
      tabGroups: [
        { id: 'g-o1', activeTabId: 'agent-session:o1' },
        { id: 'g-o2', activeTabId: 'agent-session:o3' }
      ]
    }
  ]
})

const runtimeWith =
  (tabs: () => Promise<unknown>): RuntimeCall =>
  async (method, params) => {
    if (method === 'session.tabs.listAll') return tabs()
    if (method !== 'bots.chatTree') throw new Error(`unexpected method ${method}`)
    return TREES[String(params.botId)]
  }

const fakeRuntime = runtimeWith(async () => TABS)

test('reads every bot’s chats with their open and closed items, following the item pages', async () => {
  const calls: string[] = []
  const chats = await readChats(fakeCli(ITEM_PAGES, calls), fakeRuntime)
  assert.deepEqual(
    chats.map(({ bot, sessionId, openItems, closedItems }) => `${bot} ${sessionId} open ${openItems} closed ${closedItems}`),
    ['fable f1 open 0 closed 0', 'opus o1 open 1 closed 1', 'opus o2 open 0 closed 1', 'opus o3 open 0 closed 0']
  )
  assert.deepEqual(calls.sort(), [
    'bot item list --bot fable --all --limit 100 --json',
    'bot item list --bot opus --all --limit 100 --cursor c1 --json',
    'bot item list --bot opus --all --limit 100 --json',
    'bot list --json'
  ])
})

test('fails the whole read when bots.chatTree cannot be read', async () => {
  const failing: RuntimeCall = async (_method, params) => {
    if (params.botId === 'bot-o') throw new Error('connect ECONNREFUSED')
    return TREES[String(params.botId)]
  }
  await assert.rejects(readChats(fakeCli(ITEM_PAGES, []), failing), /ECONNREFUSED/)
  const refused: RuntimeCall = async () => ({ ok: false, error: { code: 'method_not_found', message: 'bots.chatTree' } })
  await assert.rejects(readChats(fakeCli(ITEM_PAGES, []), refused), /method_not_found/)
})

test('fails the whole read when the items read do not add up to Orca’s count', async () => {
  const skipped = { ...ITEM_PAGES, 'opus|c1': ok({ items: [], counts: { waiting: 1, done: 2 }, nextCursor: null }) }
  await assert.rejects(readChats(fakeCli(skipped, []), fakeRuntime), /read 2 items but Orca counts 3/)
})

test('marks the chats whose tab is selected, one per tab group', async () => {
  const chats = await readChats(fakeCli(ITEM_PAGES, []), fakeRuntime)
  assert.deepEqual(
    chats.filter(({ isSelected }) => isSelected).map(({ sessionId }) => sessionId),
    ['f1', 'o1', 'o3']
  )
})

test('a failed or malformed tab read changes nothing in a sweep that would otherwise hide every chat', async () => {
  const settings = { enabled: true, dryRun: false, waitMinutes: 0, longWaitHours: 0, excludedBots: [], sweepSeconds: 120 }
  const runSweep = async (tabs: () => Promise<unknown>) => {
    const calls: string[] = []
    const saved: unknown[] = []
    const rpc: SessionRpc = {
      close: async (sessionId) => void calls.push(`close ${sessionId}`),
      reveal: async (sessionId) => void calls.push(`reveal ${sessionId}`)
    }
    const result = await sweep(settings, 'apply', {
      readChats: () => readChats(fakeCli(ITEM_PAGES, []), runtimeWith(tabs)),
      loadHidden: async () => ({}),
      saveHidden: async (hidden) => void saved.push(hidden),
      rpc,
      now: () => 1796280818897 + 1
    })
    return { kind: result.kind, calls, saved }
  }
  const noTabs = ok({ snapshots: [] })
  assert.deepEqual(await runSweep(async () => noTabs), {
    kind: 'swept',
    calls: ['close f1', 'close o2', 'close o3'],
    saved: [{ f1: { hiddenAt: 1796280818898 }, o2: { hiddenAt: 1796280818898 }, o3: { hiddenAt: 1796280818898 } }]
  })
  const failures: (() => Promise<unknown>)[] = [
    async () => Promise.reject(new Error('connect ECONNREFUSED')),
    async () => ({ ok: false, error: { code: 'method_not_found', message: 'session.tabs.listAll' } }),
    async () => ok({ snapshots: 'none' }),
    async () => ok({ snapshots: [{ worktree: 'folder:fable', tabs: [{ type: 'agent-session', id: 'x', sessionId: 'f1' }], tabGroups: [] }] })
  ]
  for (const tabs of failures) assert.deepEqual(await runSweep(tabs), { kind: 'read-failed', calls: [], saved: [] })
})
