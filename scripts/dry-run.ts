// Prints what one sweep would do now, over every bot, without changing anything: for each chat with
// a visible tab, whether it would be hidden and why, then the actions for chats hidden earlier.
// Runs outside the plugin host:
//   node scripts/dry-run.ts [--wait-minutes N] [--long-wait-hours N] [--exclude a,b] [--storage <storage.json>]
// Without --storage it plans as if the plugin had hidden nothing yet. With it, it reads the record
// from a copy of the plugin's storage file; it never writes it.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { findOrcaInstall } from '../src/orca-install.ts'
import { cliRunner, loadRuntimeCall, readChats, type RunCli, type RuntimeCall } from '../src/orca-edges.ts'
import { DEFAULT_SETTINGS, parseBotList, parseHiddenRecord } from '../src/parse.ts'
import { review } from '../src/plan.ts'
import type { HiddenRecord, Settings } from '../src/types.ts'

const { values } = parseArgs({
  options: {
    'wait-minutes': { type: 'string' },
    'long-wait-hours': { type: 'string' },
    exclude: { type: 'string' },
    storage: { type: 'string' }
  }
})

const wholeNumber = (value: string | undefined, fallback: number, flag: string): number => {
  const number = Number(value ?? fallback)
  if (!Number.isInteger(number) || number < 0) throw new Error(`${flag} takes a whole number >= 0`)
  return number
}

const settings: Settings = {
  ...DEFAULT_SETTINGS,
  waitMinutes: wholeNumber(values['wait-minutes'], DEFAULT_SETTINGS.waitMinutes, '--wait-minutes'),
  longWaitHours: wholeNumber(values['long-wait-hours'], DEFAULT_SETTINGS.longWaitHours, '--long-wait-hours'),
  excludedBots: parseBotList(values.exclude ?? '')
}

const hiddenFrom = (path: string | undefined): HiddenRecord => {
  if (path === undefined) return {}
  const stored: unknown = JSON.parse(readFileSync(path, 'utf8'))
  const hidden = typeof stored === 'object' && stored !== null ? (stored as { hidden?: unknown }).hidden : undefined
  return parseHiddenRecord(hidden)
}

const lookup = findOrcaInstall()
if (!lookup.install) throw new Error(`Orca CLI not found; tried ${lookup.tried.join('; ')}`)

const cli = cliRunner(lookup.install.cliPath)
const runtime = loadRuntimeCall(lookup.install)
let cliCalls = 0
const rpcCalls = new Map<string, number>()
const run: RunCli = (args) => {
  cliCalls += 1
  return cli(args)
}
const call: RuntimeCall = (method, params) => {
  rpcCalls.set(method, (rpcCalls.get(method) ?? 0) + 1)
  return runtime(method, params)
}

const hidden = hiddenFrom(values.storage)
const started = performance.now()
const chats = await readChats(run, call)
const readMs = Math.round(performance.now() - started)
const now = Date.now()
const verdicts = review(chats, hidden, settings, now)
const byId = new Map(chats.map((chat) => [chat.sessionId, chat]))

const label = (kind: string): string => ({ hide: 'HIDE', hold: 'keep', reveal: 'REVEAL', forget: 'forget' })[kind] ?? kind

console.log(`Orca: ${lookup.install.contentsDir} (found via ${lookup.via})`)
console.log(`now ${new Date(now).toISOString()}, waitMinutes ${settings.waitMinutes}, longWaitHours ${settings.longWaitHours}, excluded [${settings.excludedBots.join(', ')}]`)
const rpcText = [...rpcCalls].map(([method, n]) => `${n} ${method}`).join(' + ')
console.log(`read: ${cliCalls} CLI calls + ${rpcText} calls in ${readMs} ms`)
console.log(`record: ${Object.keys(hidden).length} chats${values.storage ? ` from ${values.storage}` : ' (none read)'}`)
const visible = chats.filter((chat) => chat.tabVisible).length
const selected = chats.filter((chat) => chat.isSelected).length
console.log(`${chats.length} chats, ${visible} with a visible tab, ${selected} with a selected tab`)
console.log('')
for (const verdict of verdicts) {
  const chat = byId.get(verdict.sessionId)
  const who = chat
    ? `${chat.bot.padEnd(9)} ${verdict.sessionId}  ${chat.origin.padEnd(5)} ${chat.tabVisible ? 'tab ' : 'gone'}  ${JSON.stringify(chat.title)}`
    : verdict.sessionId
  const why = 'reason' in verdict ? `  (${verdict.reason})` : ''
  console.log(`${label(verdict.kind).padEnd(6)} ${who}${why}`)
}
