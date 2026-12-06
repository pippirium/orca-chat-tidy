// One reconcile pass: read the current state, plan, and apply only the difference.
import { plan, recordAfter } from './plan.ts'
import type { SessionRpc } from './orca-edges.ts'
import type { Action, Chat, HiddenRecord, Settings } from './types.ts'

/** `apply` changes the sidebar; `dry-run` and `paused` (an earlier hide or show failed) only plan. */
export type SweepMode = 'apply' | 'dry-run' | 'paused'

export type SweepDeps = {
  readChats: () => Promise<Chat[]>
  loadHidden: () => Promise<HiddenRecord>
  saveHidden: (hidden: HiddenRecord) => Promise<void>
  rpc: SessionRpc
  now: () => number
}

export type SweepResult =
  | { kind: 'read-failed'; error: string }
  | {
      kind: 'swept'
      mode: SweepMode
      chats: Chat[]
      planned: Action[]
      applied: Action[]
      failure: { action: Action; error: string } | null
    }

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const applyOne = async (rpc: SessionRpc, action: Action): Promise<void> => {
  if (action.kind === 'hide') await rpc.close(action.sessionId)
  if (action.kind === 'reveal') await rpc.reveal(action.sessionId)
}

export async function sweep(settings: Settings, mode: SweepMode, deps: SweepDeps): Promise<SweepResult> {
  let chats: Chat[]
  let hidden: HiddenRecord
  try {
    ;[chats, hidden] = await Promise.all([deps.readChats(), deps.loadHidden()])
  } catch (error) {
    return { kind: 'read-failed', error: errorText(error) }
  }
  const planned = plan(chats, hidden, settings, deps.now())
  if (mode !== 'apply') return { kind: 'swept', mode, chats, planned, applied: [], failure: null }
  const applied: Action[] = []
  let record = hidden
  let failure: { action: Action; error: string } | null = null
  // In order, stopping at the first failure: after one, the RPC is not trusted to change anything.
  for (const action of planned) {
    try {
      await applyOne(deps.rpc, action)
    } catch (error) {
      failure = { action, error: errorText(error) }
      break
    }
    record = recordAfter(record, action, deps.now())
    applied.push(action)
  }
  if (applied.length > 0) await deps.saveHidden(record)
  return { kind: 'swept', mode, chats, planned, applied, failure }
}
