import { assert, describe, test } from 'orca/testing'
import { review } from './plan.ts'
import type { Chat, Settings, Verdict } from './types.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0)

const settings = (overrides: Partial<Settings> = {}): Settings => ({
  enabled: true,
  waitMinutes: 60,
  longWaitHours: 24,
  excludedBots: [],
  sweepSeconds: 120,
  ...overrides
})

/** A finished chat under the short wait: open, idle, two items both closed, idle 90 minutes. */
const chat = (overrides: Partial<Chat> = {}): Chat => ({
  bot: 'fable',
  sessionId: 'chat-1',
  title: 'Fix the build',
  isHome: false,
  isClosed: false,
  isOpen: true,
  live: 'idle',
  lastActivityAt: NOW - 90 * MINUTE,
  openItems: 0,
  closedItems: 2,
  ...overrides
})

const verdictOf = (one: Chat, options: Partial<Settings> = {}): Verdict => {
  const [verdict, ...rest] = review([one], settings(options), NOW)
  assert.equal(rest.length, 0)
  assert.ok(verdict, 'expected a verdict')
  return verdict
}

const kindOf = (one: Chat, options: Partial<Settings> = {}): Verdict['kind'] => verdictOf(one, options).kind

describe('only open chats are judged', () => {
  test('gives no verdict for a chat Orca does not list as open', () => {
    assert.deepEqual(review([chat({ isOpen: false })], settings(), NOW), [])
  })

  test('judges every open chat, finished or not', () => {
    const chats = [chat({ sessionId: 'a' }), chat({ sessionId: 'b', openItems: 1 }), chat({ sessionId: 'c', isOpen: false })]
    assert.deepEqual(
      review(chats, settings(), NOW).map(({ kind, sessionId }) => [sessionId, kind]),
      [
        ['a', 'finished'],
        ['b', 'keep']
      ]
    )
  })
})

describe('rule 1: not a Home Chat, not closed, bot not excluded', () => {
  test('never counts a Home Chat', () => {
    assert.deepEqual(verdictOf(chat({ isHome: true })), { kind: 'keep', sessionId: 'chat-1', reason: 'Home Chat' })
  })

  test('never counts a chat Orca lists as closed', () => {
    assert.equal(verdictOf(chat({ isClosed: true })).reason, 'Orca lists it as closed')
  })

  test('never counts a chat of an excluded bot, and counts the other bots’ chats', () => {
    assert.equal(verdictOf(chat(), { excludedBots: ['fable'] }).reason, 'bot fable is excluded')
    assert.equal(kindOf(chat({ bot: 'opus' }), { excludedBots: ['fable'] }), 'finished')
  })
})

describe('rule 2: the agent is idle', () => {
  test('keeps a chat that is replying, needs the owner, or in a state Orca did not name', () => {
    assert.equal(verdictOf(chat({ live: 'replying' })).reason, 'agent is replying')
    assert.equal(verdictOf(chat({ live: 'needs-you' })).reason, 'agent is needs-you')
    assert.equal(verdictOf(chat({ live: 'unknown' })).reason, 'agent is unknown')
  })
})

describe('rule 3: no open item', () => {
  test('keeps a chat with an open item, even when its other items are closed and the wait has long passed', () => {
    const verdict = verdictOf(chat({ openItems: 1, closedItems: 3, lastActivityAt: NOW - 30 * 24 * HOUR }))
    assert.deepEqual(verdict, { kind: 'keep', sessionId: 'chat-1', reason: '1 open item' })
  })
})

describe('rule 4, short wait: a chat with items all done or canceled waits waitMinutes', () => {
  test('counts it once idle for waitMinutes, with the reason', () => {
    assert.deepEqual(verdictOf(chat()), {
      kind: 'finished',
      sessionId: 'chat-1',
      reason: '2 items all closed, idle 90 min >= 60 min'
    })
  })

  test('counts it exactly at the wait, and not a moment before', () => {
    assert.equal(kindOf(chat({ lastActivityAt: NOW - 60 * MINUTE })), 'finished')
    const early = verdictOf(chat({ lastActivityAt: NOW - 60 * MINUTE + 1 }))
    assert.deepEqual(early, { kind: 'keep', sessionId: 'chat-1', reason: '2 items all closed, idle 59 min < 60 min' })
  })

  test('follows the waitMinutes setting', () => {
    assert.equal(kindOf(chat(), { waitMinutes: 120 }), 'keep')
    assert.equal(kindOf(chat({ lastActivityAt: NOW }), { waitMinutes: 0 }), 'finished')
  })
})

describe('rule 4, long wait: a chat that never had an item waits longWaitHours', () => {
  test('keeps it under the long wait even past waitMinutes, then counts it', () => {
    const noItems = chat({ closedItems: 0 })
    assert.deepEqual(verdictOf(noItems), { kind: 'keep', sessionId: 'chat-1', reason: 'no items, idle 1 h < 24 h' })
    assert.deepEqual(verdictOf(chat({ closedItems: 0, lastActivityAt: NOW - 30 * HOUR })), {
      kind: 'finished',
      sessionId: 'chat-1',
      reason: 'no items, idle 30 h >= 24 h'
    })
  })

  test('follows the longWaitHours setting', () => {
    const noItems = chat({ closedItems: 0, lastActivityAt: NOW - 3 * HOUR })
    assert.equal(kindOf(noItems, { longWaitHours: 2 }), 'finished')
    assert.equal(kindOf(noItems, { longWaitHours: 4 }), 'keep')
  })
})

test('judges nothing at all while the plugin is turned off', () => {
  assert.deepEqual(review([chat()], settings({ enabled: false }), NOW), [])
})
