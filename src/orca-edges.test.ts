import { assert, test } from 'orca/testing'
import { readChats, type RunCli } from './orca-edges.ts'
import { sweep } from './sweep.ts'

const ok = (result: unknown): unknown => ({ id: 'local', ok: true, result })

const T = 1796280818897

const BOTS = ok({ bots: [{ id: 'bot-f', name: 'fable' }, { id: 'bot-o', name: 'opus' }] })

const chatRow = (id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  title: id,
  lastActivityAt: T,
  home: false,
  self: false,
  closed: false,
  ...overrides
})

const CHATS: Record<string, unknown> = {
  fable: ok({ bot: 'fable', chats: [chatRow('f-home', { home: true }), chatRow('f1')] }),
  opus: ok({ bot: 'opus', chats: [chatRow('o1'), chatRow('o2'), chatRow('o3')] })
}

/** Every chat but o3 is open; o2's agent has reported a later turn than its chat row. */
const AGENTS = ok({
  agents: [
    { orcaSessionId: 'f-home', kind: 'chat', state: 'done', updatedAt: T },
    { orcaSessionId: 'f1', kind: 'chat', state: 'done', updatedAt: T },
    { orcaSessionId: 'o1', kind: 'chat', state: 'working', updatedAt: T },
    { orcaSessionId: 'o2', kind: 'chat', state: 'done', updatedAt: T + 5 },
    { orcaSessionId: null, kind: 'terminal', state: 'done', updatedAt: T }
  ],
  truncated: false
})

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

type Answers = { chats?: Record<string, unknown>; agents?: () => Promise<unknown>; pages?: Record<string, unknown> }

const fakeCli =
  (calls: string[], answers: Answers = {}): RunCli =>
  async (args) => {
    calls.push(args.join(' '))
    const command = args.slice(0, 2).join(' ')
    if (command === 'bot list') return BOTS
    if (command === 'agent list') return (answers.agents ?? (async () => AGENTS))()
    if (command === 'bot chats') return (answers.chats ?? CHATS)[flag(args, '--bot')]
    const page = (answers.pages ?? ITEM_PAGES)[`${flag(args, '--bot')}|${flag(args, '--cursor')}`]
    if (page === undefined) throw new Error(`unexpected: orca ${args.join(' ')}`)
    return page
  }

test('reads every bot’s chats through the public CLI only, with open state, agent state and item counts', async () => {
  const calls: string[] = []
  const chats = await readChats(fakeCli(calls))
  assert.deepEqual(
    chats.map(
      ({ bot, sessionId, isOpen, live, openItems, closedItems }) =>
        `${bot} ${sessionId} ${isOpen ? 'open' : 'not-open'} ${live} open ${openItems} closed ${closedItems}`
    ),
    [
      'fable f-home open idle open 0 closed 0',
      'fable f1 open idle open 0 closed 0',
      'opus o1 open replying open 1 closed 1',
      'opus o2 open idle open 0 closed 1',
      'opus o3 not-open unknown open 0 closed 0'
    ]
  )
  assert.deepEqual(calls.sort(), [
    'agent list --json',
    'bot chats --bot fable --json',
    'bot chats --bot opus --json',
    'bot item list --bot fable --all --limit 100 --json',
    'bot item list --bot opus --all --limit 100 --cursor c1 --json',
    'bot item list --bot opus --all --limit 100 --json',
    'bot list --json'
  ])
})

test('takes the later of the chat’s and the agent’s last activity', async () => {
  const chats = await readChats(fakeCli([]))
  assert.deepEqual(
    chats.map(({ sessionId, lastActivityAt }) => [sessionId, lastActivityAt - T]),
    [
      ['f-home', 0],
      ['f1', 0],
      ['o1', 0],
      ['o2', 5],
      ['o3', 0]
    ]
  )
})

test('fails the whole read when a bot’s chats cannot be read', async () => {
  const refused = { ...CHATS, opus: { ok: false, error: { code: 'bot_not_found', message: 'opus' } } }
  await assert.rejects(readChats(fakeCli([], { chats: refused })), /bot_not_found/)
})

test('fails the whole read when the items read do not add up to Orca’s count', async () => {
  const skipped = { ...ITEM_PAGES, 'opus|c1': ok({ items: [], counts: { waiting: 1, done: 2 }, nextCursor: null }) }
  await assert.rejects(readChats(fakeCli([], { pages: skipped })), /read 2 items but Orca counts 3/)
})

test('a failed or malformed agent list makes the sweep a failed read, never a judgement', async () => {
  const settings = { enabled: true, waitMinutes: 0, longWaitHours: 0, excludedBots: [], sweepSeconds: 120 }
  const runSweep = async (agents?: () => Promise<unknown>) => {
    const result = await sweep(settings, { readChats: () => readChats(fakeCli([], agents ? { agents } : {})), now: () => T + 10 })
    return result.kind === 'reviewed'
      ? result.verdicts.filter(({ kind }) => kind === 'finished').map(({ sessionId }) => sessionId)
      : result.kind
  }
  assert.deepEqual(await runSweep(), ['f1', 'o2'])
  const failures: (() => Promise<unknown>)[] = [
    async () => Promise.reject(new Error('connect ECONNREFUSED')),
    async () => ({ ok: false, error: { code: 'runtime_unavailable', message: 'Orca is not running' } }),
    async () => ok({ agents: 'none' }),
    async () => ok({ agents: [{ orcaSessionId: '', kind: 'chat', state: 'done' }] })
  ]
  for (const agents of failures) assert.equal(await runSweep(agents), 'read-failed')
})
