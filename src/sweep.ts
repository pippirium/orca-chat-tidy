// One pass: read the current state and judge each open chat. It changes nothing in Orca.
import { review } from './plan.ts'
import type { Chat, Settings, Verdict } from './types.ts'

export type SweepDeps = {
  readChats: () => Promise<Chat[]>
  now: () => number
}

export type SweepResult =
  | { kind: 'read-failed'; error: string }
  | { kind: 'reviewed'; chats: Chat[]; verdicts: Verdict[] }

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export async function sweep(settings: Settings, deps: SweepDeps): Promise<SweepResult> {
  let chats: Chat[]
  try {
    chats = await deps.readChats()
  } catch (error) {
    return { kind: 'read-failed', error: errorText(error) }
  }
  return { kind: 'reviewed', chats, verdicts: review(chats, settings, deps.now()) }
}
