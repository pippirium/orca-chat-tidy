// Prints what one sweep finds now, over every bot: for each open chat, whether it is finished and
// why. It only reads, through the supported `orca` CLI, and runs outside the plugin host:
//   node scripts/report.ts [--wait-minutes N] [--long-wait-hours N] [--exclude a,b]
import { parseArgs } from 'node:util'
import { findOrcaInstall } from '../src/orca-install.ts'
import { cliRunner, readChats, type RunCli } from '../src/orca-edges.ts'
import { DEFAULT_SETTINGS, parseBotList } from '../src/parse.ts'
import { review } from '../src/plan.ts'
import type { Settings } from '../src/types.ts'

const { values } = parseArgs({
  options: {
    'wait-minutes': { type: 'string' },
    'long-wait-hours': { type: 'string' },
    exclude: { type: 'string' }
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

const lookup = findOrcaInstall()
if (!lookup.install) throw new Error(`Orca CLI not found; tried ${lookup.tried.join('; ')}`)

const cli = cliRunner(lookup.install.cliPath)
let cliCalls = 0
const run: RunCli = (args) => {
  cliCalls += 1
  return cli(args)
}

const started = performance.now()
const chats = await readChats(run)
const readMs = Math.round(performance.now() - started)
const now = Date.now()
const verdicts = review(chats, settings, now)
const byId = new Map(chats.map((chat) => [chat.sessionId, chat]))

console.log(`Orca: ${lookup.install.contentsDir} (found via ${lookup.via})`)
console.log(`now ${new Date(now).toISOString()}, waitMinutes ${settings.waitMinutes}, longWaitHours ${settings.longWaitHours}, excluded [${settings.excludedBots.join(', ')}]`)
console.log(`read: ${cliCalls} CLI calls in ${readMs} ms`)
const finished = verdicts.filter(({ kind }) => kind === 'finished').length
console.log(`${chats.length} chats, ${verdicts.length} open, ${finished} finished`)
console.log('')
for (const verdict of verdicts) {
  const chat = byId.get(verdict.sessionId)
  const who = chat ? `${chat.bot.padEnd(9)} ${verdict.sessionId}  ${JSON.stringify(chat.title)}` : verdict.sessionId
  console.log(`${(verdict.kind === 'finished' ? 'DONE' : 'keep').padEnd(5)} ${who}  (${verdict.reason})`)
}
