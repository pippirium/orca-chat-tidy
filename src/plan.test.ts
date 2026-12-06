import { assert, describe, test } from 'orca/testing'
import { plan, recordAfter, review } from './plan.ts'
import type { Action, Chat, HiddenRecord, Settings } from './types.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0)

const settings = (overrides: Partial<Settings> = {}): Settings => ({
  enabled: true,
  dryRun: false,
  waitMinutes: 60,
  longWaitHours: 24,
  excludedBots: [],
  sweepSeconds: 120,
  ...overrides
})

/** A finished chat under the short wait: read, two items both closed, idle 90 minutes. */
const chat = (overrides: Partial<Chat> = {}): Chat => ({
  bot: 'fable',
  sessionId: 'chat-1',
  title: 'Fix the build',
  origin: 'side',
  isClosed: false,
  tabVisible: true,
  isSelected: false,
  live: 'idle',
  runningWorkers: 0,
  unread: false,
  lastActivityAt: NOW - 90 * MINUTE,
  openItems: 0,
  closedItems: 2,
  ...overrides
})

const kinds = (actions: readonly Action[]): string[] => actions.map(({ kind, sessionId }) => `${kind} ${sessionId}`)

const holdReason = (one: Chat, hidden: HiddenRecord = {}, options: Partial<Settings> = {}): string => {
  const verdicts = review([one], hidden, settings(options), NOW)
  const verdict = verdicts[0]
  assert.equal(verdicts.length, 1)
  if (verdict?.kind !== 'hold') throw new Error(`expected a hold, got ${JSON.stringify(verdict)}`)
  return verdict.reason
}

describe('not the selected tab: a chat the owner has open stays', () => {
  test('keeps a selected chat that meets every other clause, and hides it once it is no longer selected', () => {
    const open = chat({ isSelected: true })
    assert.deepEqual(plan([open], {}, settings({ waitMinutes: 0, longWaitHours: 0 }), NOW), [])
    assert.equal(holdReason(open), 'selected tab')
    assert.deepEqual(plan([{ ...open, isSelected: false }], {}, settings(), NOW), [
      { kind: 'hide', sessionId: 'chat-1', reason: 'finished: read, 2 items all closed, idle 90 min >= 60 min' }
    ])
  })

  test('is the first reason given, ahead of the other clauses that never depend on time', () => {
    const busy = chat({ isSelected: true, origin: 'home', live: 'replying', runningWorkers: 1, openItems: 1 })
    assert.equal(holdReason(busy), 'selected tab')
  })

  test('also blocks the hide of a chat that finished again after the owner reopened it', () => {
    const record: HiddenRecord = { 'chat-1': { hiddenAt: NOW - 2 * HOUR } }
    const again = chat({ isSelected: true, lastActivityAt: NOW - HOUR - MINUTE })
    assert.deepEqual(plan([again], record, settings(), NOW), [])
    assert.equal(holdReason(again, record), 'selected tab')
    assert.deepEqual(kinds(plan([{ ...again, isSelected: false }], record, settings(), NOW)), ['hide chat-1'])
  })
})

describe('rule 1: not a Home Chat, not closed, bot not excluded', () => {
  test('never hides a Home Chat', () => {
    assert.deepEqual(plan([chat({ origin: 'home' })], {}, settings(), NOW), [])
    assert.equal(holdReason(chat({ origin: 'home' })), 'Home Chat')
  })

  test('never hides a chat Orca lists as closed', () => {
    assert.deepEqual(plan([chat({ isClosed: true })], {}, settings(), NOW), [])
  })

  test('never hides a chat of an excluded bot, and hides the other bots’ chats', () => {
    const chats = [chat({ bot: 'papers', sessionId: 'a' }), chat({ bot: 'opus', sessionId: 'b' })]
    assert.deepEqual(plan(chats, {}, settings({ excludedBots: ['papers', 'opus'] }), NOW), [])
    assert.deepEqual(kinds(plan(chats, {}, settings({ excludedBots: ['papers'] }), NOW)), ['hide b'])
  })

  test('any origin other than home may go', () => {
    const origins = ['side', 'automation', 'slack', 'github', 'linear', 'something-new']
    const chats = origins.map((origin, index) => chat({ origin, sessionId: `c${index}` }))
    assert.deepEqual(kinds(plan(chats, {}, settings(), NOW)), origins.map((_, index) => `hide c${index}`))
  })
})

describe('rule 2: the agent is idle', () => {
  test('keeps a chat that is replying, needs the owner, or in a state Orca did not name', () => {
    for (const live of ['replying', 'needs-you', 'unknown'] as const) {
      assert.deepEqual(plan([chat({ live })], {}, settings(), NOW), [], live)
      assert.equal(holdReason(chat({ live })), `agent is ${live}`)
    }
  })
})

describe('rule 3: no running worker', () => {
  test('keeps a chat with a running worker', () => {
    assert.deepEqual(plan([chat({ runningWorkers: 1 })], {}, settings(), NOW), [])
    assert.equal(holdReason(chat({ runningWorkers: 2 })), '2 workers running')
  })
})

describe('rule 4: no open item', () => {
  test('keeps a chat with an open item, even when its other items are closed and the wait has long passed', () => {
    const open = chat({ openItems: 1, closedItems: 5, lastActivityAt: NOW - 30 * 24 * HOUR })
    assert.deepEqual(plan([open], {}, settings(), NOW), [])
    assert.equal(holdReason(open), '1 open item')
  })
})

describe('rule 5, short wait: read, with items all done or canceled, waits waitMinutes', () => {
  test('hides once idle for waitMinutes, with the reason', () => {
    const actions = plan([chat({ lastActivityAt: NOW - 61 * MINUTE })], {}, settings(), NOW)
    assert.deepEqual(actions, [
      { kind: 'hide', sessionId: 'chat-1', reason: 'finished: read, 2 items all closed, idle 61 min >= 60 min' }
    ])
  })

  test('hides exactly at the wait, and not a moment before', () => {
    assert.deepEqual(kinds(plan([chat({ lastActivityAt: NOW - 60 * MINUTE })], {}, settings(), NOW)), ['hide chat-1'])
    const early = chat({ lastActivityAt: NOW - 60 * MINUTE + 1 })
    assert.deepEqual(plan([early], {}, settings(), NOW), [])
    assert.equal(holdReason(early), 'read, 2 items all closed, idle 59 min < 60 min')
  })

  test('follows the waitMinutes setting', () => {
    const recent = chat({ closedItems: 1, lastActivityAt: NOW - 10 * MINUTE })
    assert.deepEqual(plan([recent], {}, settings({ waitMinutes: 11 }), NOW), [])
    assert.deepEqual(kinds(plan([recent], {}, settings({ waitMinutes: 10 }), NOW)), ['hide chat-1'])
    assert.deepEqual(kinds(plan([chat({ lastActivityAt: NOW })], {}, settings({ waitMinutes: 0 }), NOW)), ['hide chat-1'])
  })
})

describe('rule 5, long wait: an unread chat or a chat with no item waits longWaitHours', () => {
  const cases: readonly { name: string; overrides: Partial<Chat>; why: string }[] = [
    { name: 'read, no items', overrides: { closedItems: 0 }, why: 'no items' },
    { name: 'unread, items all closed', overrides: { unread: true }, why: 'unread' },
    { name: 'unread, no items', overrides: { unread: true, closedItems: 0 }, why: 'unread' }
  ]

  for (const { name, overrides, why } of cases) {
    test(`${name}: keeps it past waitMinutes and hides it once idle for longWaitHours`, () => {
      const past = chat({ ...overrides, lastActivityAt: NOW - 23 * HOUR - 59 * MINUTE })
      assert.deepEqual(plan([past], {}, settings(), NOW), [])
      assert.equal(holdReason(past), `${why}, idle 23 h < 24 h`)
      const due = chat({ ...overrides, lastActivityAt: NOW - 24 * HOUR })
      assert.deepEqual(plan([due], {}, settings(), NOW), [
        { kind: 'hide', sessionId: 'chat-1', reason: `finished: ${why}, idle 24 h >= 24 h` }
      ])
    })
  }

  test('follows the longWaitHours setting', () => {
    const unread = chat({ unread: true, lastActivityAt: NOW - 3 * HOUR })
    assert.deepEqual(plan([unread], {}, settings({ longWaitHours: 4 }), NOW), [])
    assert.deepEqual(kinds(plan([unread], {}, settings({ longWaitHours: 3 }), NOW)), ['hide chat-1'])
    assert.deepEqual(kinds(plan([chat({ closedItems: 0, lastActivityAt: NOW })], {}, settings({ longWaitHours: 0 }), NOW)), [
      'hide chat-1'
    ])
  })
})

describe('the action for each chat', () => {
  const hiddenAt = NOW - 2 * HOUR
  const record: HiddenRecord = { 'chat-1': { hiddenAt } }

  test('tab visible, finished, no record: hide, then record hiddenAt', () => {
    const actions = plan([chat()], {}, settings(), NOW)
    assert.deepEqual(kinds(actions), ['hide chat-1'])
    const [hide] = actions
    if (hide === undefined) throw new Error('no action')
    assert.deepEqual(recordAfter({ other: { hiddenAt: 1 } }, hide, NOW), { other: { hiddenAt: 1 }, 'chat-1': { hiddenAt: NOW } })
  })

  test('tab visible, record, no activity since hiddenAt: nothing, the owner reopened it', () => {
    for (const lastActivityAt of [hiddenAt - 30 * MINUTE, hiddenAt]) {
      const reopened = chat({ lastActivityAt })
      assert.deepEqual(plan([reopened], record, settings({ waitMinutes: 0, longWaitHours: 0 }), NOW), [])
      assert.equal(holdReason(reopened, record), 'reopened after chat-tidy hid it, no activity since')
    }
  })

  test('tab visible, record, activity since hiddenAt, finished again: hide again, with a new hiddenAt', () => {
    const actions = plan([chat({ lastActivityAt: hiddenAt + MINUTE })], record, settings(), NOW)
    assert.deepEqual(actions, [
      { kind: 'hide', sessionId: 'chat-1', reason: 'finished again: read, 2 items all closed, idle 119 min >= 60 min' }
    ])
    const [hide] = actions
    if (hide === undefined) throw new Error('no action')
    assert.deepEqual(recordAfter(record, hide, NOW), { 'chat-1': { hiddenAt: NOW } })
  })

  test('tab visible, record, activity since hiddenAt, not finished: nothing yet, and the record stays', () => {
    const working = chat({ lastActivityAt: NOW - MINUTE, live: 'replying' })
    assert.deepEqual(plan([working], record, settings(), NOW), [])
    assert.equal(holdReason(working, record), 'agent is replying')
  })

  test('tab hidden, record, activity since hiddenAt: reveal, then forget', () => {
    const resumed = chat({ tabVisible: false, lastActivityAt: hiddenAt + 1, live: 'replying', openItems: 1 })
    const actions = plan([resumed], record, settings(), NOW)
    assert.deepEqual(actions, [{ kind: 'reveal', sessionId: 'chat-1', reason: 'active since chat-tidy hid it' }])
    const [reveal] = actions
    if (reveal === undefined) throw new Error('no action')
    assert.deepEqual(recordAfter({ ...record, other: { hiddenAt: 1 } }, reveal, NOW), { other: { hiddenAt: 1 } })
  })

  test('tab hidden, record, activity since hiddenAt: reveals even a chat of a bot excluded after the hide', () => {
    const resumed = chat({ tabVisible: false, lastActivityAt: hiddenAt + 1 })
    assert.deepEqual(kinds(plan([resumed], record, settings({ excludedBots: ['fable'] }), NOW)), ['reveal chat-1'])
  })

  test('tab hidden, record, no activity since hiddenAt: nothing, it stays hidden', () => {
    const quiet = chat({ tabVisible: false, lastActivityAt: hiddenAt - MINUTE })
    assert.deepEqual(review([quiet], record, settings(), NOW), [])
  })

  test('tab hidden, no record: nothing, the owner or someone else hid it', () => {
    const others = [
      chat({ sessionId: 'finished', tabVisible: false }),
      chat({ sessionId: 'busy', tabVisible: false, live: 'replying', lastActivityAt: NOW })
    ]
    assert.deepEqual(review(others, {}, settings(), NOW), [])
  })

  test('record, chat closed or no longer listed: forget, without revealing', () => {
    const hidden: HiddenRecord = { 'chat-1': { hiddenAt }, gone: { hiddenAt } }
    const closed = chat({ isClosed: true, tabVisible: false, lastActivityAt: NOW })
    assert.deepEqual(plan([closed], hidden, settings(), NOW), [
      { kind: 'forget', sessionId: 'chat-1' },
      { kind: 'forget', sessionId: 'gone' }
    ])
    const [forget] = plan([closed], hidden, settings(), NOW)
    if (forget === undefined) throw new Error('no action')
    assert.deepEqual(recordAfter(hidden, forget, NOW), { gone: { hiddenAt } })
  })
})

test('does nothing at all while the plugin is turned off', () => {
  const hidden: HiddenRecord = { resumed: { hiddenAt: NOW - HOUR } }
  const chats = [chat(), chat({ sessionId: 'resumed', tabVisible: false, lastActivityAt: NOW })]
  assert.deepEqual(review(chats, hidden, settings({ enabled: false }), NOW), [])
})

test('plans hides, reveals and forgets together, leaving the rest untouched', () => {
  const hiddenAt = NOW - 3 * HOUR
  const hidden: HiddenRecord = {
    reopened: { hiddenAt },
    resumed: { hiddenAt },
    quiet: { hiddenAt },
    gone: { hiddenAt }
  }
  const chats = [
    chat({ sessionId: 'reopened', lastActivityAt: hiddenAt - HOUR }),
    chat({ sessionId: 'resumed', tabVisible: false, lastActivityAt: NOW - MINUTE, live: 'replying' }),
    chat({ sessionId: 'quiet', tabVisible: false, lastActivityAt: hiddenAt - HOUR }),
    chat({ sessionId: 'finished' }),
    chat({ sessionId: 'fresh', lastActivityAt: NOW - MINUTE }),
    chat({ sessionId: 'home', origin: 'home' }),
    chat({ sessionId: 'hidden-by-owner', tabVisible: false })
  ]
  assert.deepEqual(kinds(plan(chats, hidden, settings(), NOW)), ['reveal resumed', 'hide finished', 'forget gone'])
  assert.deepEqual(
    review(chats, hidden, settings(), NOW).map(({ kind, sessionId }) => `${kind} ${sessionId}`),
    ['hold reopened', 'reveal resumed', 'hide finished', 'hold fresh', 'hold home', 'forget gone']
  )
})
