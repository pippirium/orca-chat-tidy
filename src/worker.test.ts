import { setImmediate } from 'node:timers/promises'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { Chat, Verdict } from './types.ts'
import * as main from './worker.ts'

/** The first sweep runs in the background after activate returns; let it reach the host. */
const until = async (done: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200 && !done(); turn += 1) await setImmediate()
}

test('loads as Orca loads it and, when turned off, only says so in the status bar', async () => {
  const host = mockHost({ settings: { enabled: false } })
  const worker = await mountWorker(main, { host })
  await until(() => host.callsOf('statusBar.update').length > 0)
  assert.deepEqual(host.callsOf('statusBar.update'), [
    { id: 'status', text: 'Chat Tidy: off', tone: 'neutral', tooltip: 'Turned off in Settings' }
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

const chat = (n: number): Chat => ({
  bot: 'fable',
  sessionId: `chat-${n}`,
  title: `Task ${n}`,
  isHome: false,
  isClosed: false,
  isOpen: true,
  live: 'idle',
  lastActivityAt: 1,
  openItems: 0,
  closedItems: 1
})

const done = (n: number): Verdict => ({ kind: 'finished', sessionId: `chat-${n}`, reason: 'done' })

test('the tooltip names the finished chats, at most ten, and says how many more', () => {
  const chats = Array.from({ length: 12 }, (_, n) => chat(n))
  assert.equal(main.finishedTooltip([], chats), 'No finished bot chats are open.')
  assert.equal(main.finishedTooltip([done(0)], chats), 'Finished, ready to close:\n• fable "Task 0"')
  const tooltip = main.finishedTooltip(chats.map((_, n) => done(n)), chats).split('\n')
  assert.equal(tooltip.length, 12)
  assert.equal(tooltip[10], '• fable "Task 9"')
  assert.equal(tooltip[11], 'and 2 more')
})
