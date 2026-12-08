// Chat Tidy worker. Orca keeps it running while the plugin is enabled, because the plugin has a
// status bar item; it sweeps every `sweepSeconds`, and sooner after a settings change. It only
// reads: it counts the finished bot chats in the status bar and logs them, and you close them.
import { clearTimeout, setTimeout } from 'node:timers'
import type { OrcaWorkerApi } from 'orca/worker'
import { findOrcaInstall } from './orca-install.ts'
import { cliRunner, readChats } from './orca-edges.ts'
import { DEFAULT_SETTINGS, parseSettings } from './parse.ts'
import { sweep, type SweepResult } from './sweep.ts'
import type { Chat, Settings, Verdict } from './types.ts'

const STATUS_ITEM = 'status'
/** How many finished chats the tooltip names before it says how many more there are. */
const TOOLTIP_CHATS = 10

type Tone = 'neutral' | 'accent' | 'warning'

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const nameOf = (sessionId: string, chats: readonly Chat[]): string => {
  const chat = chats.find((candidate) => candidate.sessionId === sessionId)
  return chat ? `${chat.bot} "${chat.title ?? ''}"` : sessionId
}

const describe = (verdict: Verdict, chats: readonly Chat[]): string =>
  `${verdict.kind} ${nameOf(verdict.sessionId, chats)} (${verdict.sessionId}): ${verdict.reason}`

/** The status bar tooltip: the finished chats by name, at most TOOLTIP_CHATS of them. */
export const finishedTooltip = (finished: readonly Verdict[], chats: readonly Chat[]): string => {
  if (finished.length === 0) return 'No finished bot chats are open.'
  const names = finished.slice(0, TOOLTIP_CHATS).map(({ sessionId }) => `• ${nameOf(sessionId, chats)}`)
  const more = finished.length > TOOLTIP_CHATS ? [`and ${finished.length - TOOLTIP_CHATS} more`] : []
  return ['Finished, ready to close:', ...names, ...more].join('\n')
}

let stopWorker: (() => void) | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const lookup = findOrcaInstall()
  const install = lookup.install
  const missingCli = install ? '' : `Could not find the Orca CLI (tried ${lookup.tried.join('; ')}).`
  // The finished chats the last sweep logged, so each one is logged once when it becomes finished.
  let logged: ReadonlySet<string> = new Set()
  let timer: ReturnType<typeof setTimeout> | undefined
  let sweeping = false
  let sweepAgain = false
  let stopped = false

  const status = (text: string, tone: Tone, tooltip: string): void => {
    orca.host
      .call('statusBar.update', { id: STATUS_ITEM, text, tone, tooltip })
      .catch((error: unknown) => orca.log(`status bar update failed: ${errorText(error)}`))
  }

  const report = (result: SweepResult): void => {
    if (result.kind === 'read-failed') {
      orca.log(`sweep skipped, could not read chats: ${result.error}`)
      return status('Chat Tidy: read failed', 'warning', result.error)
    }
    const { chats, verdicts } = result
    const finished = verdicts.filter(({ kind }) => kind === 'finished')
    for (const verdict of finished) if (!logged.has(verdict.sessionId)) orca.log(describe(verdict, chats))
    logged = new Set(finished.map(({ sessionId }) => sessionId))
    orca.log(`sweep: ${chats.length} chats, ${verdicts.length} open, ${finished.length} finished`)
    status(
      `Chat Tidy: ${finished.length} finished`,
      finished.length > 0 ? 'accent' : 'neutral',
      finishedTooltip(finished, chats)
    )
  }

  const runSweep = async (settings: Settings): Promise<void> => {
    if (!install) {
      orca.log(missingCli)
      return status('Chat Tidy: no CLI', 'warning', missingCli)
    }
    report(await sweep(settings, { readChats: () => readChats(cliRunner(install.cliPath)), now: Date.now }))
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
      else {
        logged = new Set()
        status('Chat Tidy: off', 'neutral', 'Turned off in Settings')
      }
    } catch (error) {
      orca.log(`sweep failed: ${errorText(error)}`)
      status('Chat Tidy: error', 'warning', errorText(error))
    } finally {
      sweeping = false
      schedule(sweepAgain ? 0 : nextSeconds * 1000)
    }
  }

  const settingsListener = orca.settings.onDidChange(() => {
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
