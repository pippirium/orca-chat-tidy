import { setImmediate } from 'node:timers/promises'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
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
  assert.deepEqual(host.callsOf('notifications.show'), [])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
