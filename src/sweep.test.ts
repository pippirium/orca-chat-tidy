import { assert, test } from 'orca/testing'
import { sweep } from './sweep.ts'
import type { Chat, Settings } from './types.ts'

const NOW = Date.UTC(2026, 11, 3, 12, 0, 0)

const SETTINGS: Settings = { enabled: true, waitMinutes: 60, longWaitHours: 24, excludedBots: [], sweepSeconds: 120 }

const finished: Chat = {
  bot: 'fable',
  sessionId: 'chat-1',
  title: 'Fix the build',
  isHome: false,
  isClosed: false,
  isOpen: true,
  live: 'idle',
  lastActivityAt: NOW - 2 * 60 * 60_000,
  openItems: 0,
  closedItems: 1
}

test('reports a failed read, and judges nothing', async () => {
  const result = await sweep(SETTINGS, { readChats: async () => Promise.reject(new Error('connect ECONNREFUSED')), now: () => NOW })
  assert.deepEqual(result, { kind: 'read-failed', error: 'connect ECONNREFUSED' })
})

test('judges the chats it read', async () => {
  const result = await sweep(SETTINGS, { readChats: async () => [finished], now: () => NOW })
  assert.deepEqual(result, {
    kind: 'reviewed',
    chats: [finished],
    verdicts: [{ kind: 'finished', sessionId: 'chat-1', reason: '1 item all closed, idle 120 min >= 60 min' }]
  })
})
