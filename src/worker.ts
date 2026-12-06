// Chat Tidy worker. Orca keeps it running while the plugin is enabled, because the plugin has a
// status bar item; it sweeps every `sweepSeconds`, and sooner after a settings change.
import { clearTimeout, setTimeout } from 'node:timers'
import type { OrcaWorkerApi } from 'orca/worker'
import { findOrcaInstall } from './orca-install.ts'
import { cliRunner, loadRuntimeCall, readChats, sessionRpc, type RuntimeCall } from './orca-edges.ts'
import { DEFAULT_SETTINGS, parseHiddenRecord, parseSettings } from './parse.ts'
import { sweep, type SweepMode, type SweepResult } from './sweep.ts'
import type { Action, Chat, HiddenRecord, Settings } from './types.ts'

const HIDDEN_KEY = 'hidden'
const STATUS_ITEM = 'status'

type Tone = 'neutral' | 'accent' | 'warning'

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const describeAction = (action: Action, chats: readonly Chat[]): string => {
  const chat = chats.find(({ sessionId }) => sessionId === action.sessionId)
  const who = chat ? `${chat.bot} "${chat.title ?? ''}" (${action.sessionId})` : action.sessionId
  return action.kind === 'forget' ? `forget ${who}` : `${action.kind} ${who}: ${action.reason}`
}

const countHides = (actions: readonly Action[]): number => actions.filter(({ kind }) => kind === 'hide').length

let stopWorker: (() => void) | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const lookup = findOrcaInstall()
  const install = lookup.install
  const missingCli = lookup.install ? '' : `Could not find the Orca CLI (tried ${lookup.tried.join('; ')}).`
  // Loaded on the first sweep; a sweep that cannot load it fails its read and changes nothing.
  let runtimeCall: RuntimeCall | null = null
  // Set when hiding or showing a chat failed; it clears, for another try, when a setting changes.
  let pausedBecause: string | null = null
  let notified = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let sweeping = false
  let sweepAgain = false
  let stopped = false

  const status = (text: string, tone: Tone, tooltip: string): void => {
    orca.host
      .call('statusBar.update', { id: STATUS_ITEM, text, tone, tooltip })
      .catch((error: unknown) => orca.log(`status bar update failed: ${errorText(error)}`))
  }

  /** Changes nothing until a setting changes, and tells the person once per worker run. */
  const pauseHiding = (problem: string): void => {
    pausedBecause = problem
    orca.log(`hiding paused: ${problem}`)
    if (notified) return
    notified = true
    orca.host
      .call('notifications.show', {
        title: 'Chat Tidy stopped hiding chats',
        body: `${problem} Nothing was changed. Change any Chat Tidy setting or restart Orca to try again.`
      })
      .catch((error: unknown) => orca.log(`notification failed: ${errorText(error)}`))
  }

  const modeFor = (settings: Settings): SweepMode => {
    if (settings.dryRun) return 'dry-run'
    return pausedBecause === null ? 'apply' : 'paused'
  }

  const report = (result: SweepResult): void => {
    if (result.kind === 'read-failed') {
      orca.log(`sweep skipped, could not read chats: ${result.error}`)
      return status('Chat Tidy: read failed', 'warning', result.error)
    }
    const { mode, chats, planned, applied, failure } = result
    for (const action of applied) orca.log(describeAction(action, chats))
    if (mode !== 'apply') for (const action of planned) orca.log(`[${mode}] would ${describeAction(action, chats)}`)
    if (failure) pauseHiding(`${describeAction(failure.action, chats)} failed: ${failure.error}.`)
    const summary = `${chats.length} chats, ${planned.length} planned, ${applied.length} applied`
    orca.log(`sweep (${mode}): ${summary}`)
    if (mode === 'dry-run') return status(`Chat Tidy: dry run, ${countHides(planned)} to hide`, 'accent', summary)
    if (pausedBecause !== null) return status('Chat Tidy: paused', 'warning', pausedBecause)
    status(`Chat Tidy: hid ${countHides(applied)}`, 'neutral', summary)
  }

  const runSweep = async (settings: Settings): Promise<void> => {
    if (!install) {
      orca.log(missingCli)
      if (!settings.dryRun) pauseHiding(missingCli)
      return status('Chat Tidy: no CLI', 'warning', missingCli)
    }
    const call: RuntimeCall = async (method, params) => {
      runtimeCall ??= loadRuntimeCall(install)
      return runtimeCall(method, params)
    }
    const result = await sweep(settings, modeFor(settings), {
      readChats: () => readChats(cliRunner(install.cliPath), call),
      loadHidden: async () => parseHiddenRecord(await orca.storage.get(HIDDEN_KEY)),
      saveHidden: (hidden: HiddenRecord) => orca.storage.set(HIDDEN_KEY, hidden),
      rpc: sessionRpc(call),
      now: Date.now
    })
    report(result)
  }

  const schedule = (delayMs: number): void => {
    clearTimeout(timer)
    if (stopped) return
    timer = setTimeout(() => void tick(), delayMs)
  }

  const tick = async (): Promise<void> => {
    sweeping = true
    sweepAgain = false
    let nextSeconds = DEFAULT_SETTINGS.sweepSeconds
    try {
      const settings = parseSettings(await orca.settings.get())
      nextSeconds = settings.sweepSeconds
      if (settings.enabled) await runSweep(settings)
      else status('Chat Tidy: off', 'neutral', 'Turned off in Settings')
    } catch (error) {
      orca.log(`sweep failed: ${errorText(error)}`)
      status('Chat Tidy: error', 'warning', errorText(error))
    } finally {
      sweeping = false
      schedule(sweepAgain ? 0 : nextSeconds * 1000)
    }
  }

  const settingsListener = orca.settings.onDidChange(() => {
    pausedBecause = null
    if (sweeping) sweepAgain = true
    else schedule(0)
  })

  stopWorker = () => {
    stopped = true
    clearTimeout(timer)
    settingsListener.dispose()
  }

  orca.log(lookup.install ? `using ${lookup.install.contentsDir} (found via ${lookup.via})` : missingCli)
  void tick()
}

export function deactivate(): void {
  stopWorker?.()
  stopWorker = null
}
