import { assert, test } from 'orca/testing'
import type { SessionRpc } from './orca-edges.ts'
import { sweep, type SweepDeps } from './sweep.ts'
import type { Chat, HiddenRecord, Settings } from './types.ts'

const NOW = Date.UTC(2026, 11, 3, 12, 0, 0)

const SETTINGS: Settings = { enabled: true, dryRun: false, waitMinutes: 60, longWaitHours: 24, excludedBots: [], sweepSeconds: 120 }

const finished: Chat = {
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
  lastActivityAt: NOW - 2 * 60 * 60_000,
  openItems: 0,
  closedItems: 1
}

const recorder = () => {
  const calls: string[] = []
  const saved: HiddenRecord[] = []
  const rpc: SessionRpc = {
    close: async (sessionId) => void calls.push(`close ${sessionId}`),
    reveal: async (sessionId) => void calls.push(`reveal ${sessionId}`)
  }
  const deps = (readChats: () => Promise<Chat[]>): SweepDeps => ({
    readChats,
    loadHidden: async () => ({}),
    saveHidden: async (hidden) => void saved.push(hidden),
    rpc,
    now: () => NOW
  })
  return { calls, saved, deps }
}

test('changes nothing when the chats cannot be read', async () => {
  const { calls, saved, deps } = recorder()
  const result = await sweep(SETTINGS, 'apply', deps(async () => Promise.reject(new Error('bots.chatTree failed'))))
  assert.deepEqual(result, { kind: 'read-failed', error: 'bots.chatTree failed' })
  assert.deepEqual(calls, [])
  assert.deepEqual(saved, [])
})

test('hides a finished chat and records when', async () => {
  const { calls, saved, deps } = recorder()
  await sweep(SETTINGS, 'apply', deps(async () => [finished]))
  assert.deepEqual(calls, ['close chat-1'])
  assert.deepEqual(saved, [{ 'chat-1': { hiddenAt: NOW } }])
})

test('only plans in a dry run', async () => {
  const { calls, saved, deps } = recorder()
  const result = await sweep(SETTINGS, 'dry-run', deps(async () => [finished]))
  assert.equal(result.kind === 'swept' ? result.planned.length : -1, 1)
  assert.deepEqual(calls, [])
  assert.deepEqual(saved, [])
})

test('leaves a finished chat alone while its tab is selected', async () => {
  const { calls, saved, deps } = recorder()
  const result = await sweep(SETTINGS, 'apply', deps(async () => [{ ...finished, isSelected: true }]))
  assert.equal(result.kind === 'swept' ? result.planned.length : -1, 0)
  assert.deepEqual(calls, [])
  assert.deepEqual(saved, [])
})
