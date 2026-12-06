// Finds this Orca's CLI and its RuntimeClient module from the running process, not from a fixed
// install path. A plugin worker is forked from Orca's own executable (`…/Contents/MacOS/Orca`)
// with a minimal PATH, so `process.execPath` is the primary clue; a plain Node run started from an
// Orca terminal finds it through ORCA_CLI_COMMAND or PATH instead. macOS app layout only.
import { existsSync, realpathSync } from 'node:fs'
import { basename, delimiter, dirname, join, sep } from 'node:path'

export type OrcaInstall = {
  contentsDir: string
  cliPath: string
  runtimeClientPath: string
}

export type InstallLookup = { install: OrcaInstall; via: string } | { install: null; tried: string[] }

const CLI_PARTS = ['Resources', 'bin', 'orca']
const RUNTIME_CLIENT_PARTS = ['Resources', 'app.asar.unpacked', 'out', 'cli', 'runtime', 'client.js']

const realpathOrNull = (path: string): string | null => {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/** `<App>.app/Contents` for `<App>.app/Contents/MacOS/<exe>`. */
const contentsFromExecutable = (executable: string): string | null =>
  basename(dirname(executable)) === 'MacOS' ? dirname(dirname(executable)) : null

/** `<App>.app/Contents` for `<App>.app/Contents/Resources/bin/orca`. */
const contentsFromCli = (cli: string): string | null =>
  cli.endsWith(sep + join(...CLI_PARTS)) ? dirname(dirname(dirname(cli))) : null

const installAt = (contentsDir: string): OrcaInstall | null => {
  const cliPath = join(contentsDir, ...CLI_PARTS)
  const runtimeClientPath = join(contentsDir, ...RUNTIME_CLIENT_PARTS)
  return existsSync(cliPath) && existsSync(runtimeClientPath) ? { contentsDir, cliPath, runtimeClientPath } : null
}

export function findOrcaInstall(
  env: Readonly<Record<string, string | undefined>> = process.env,
  execPath: string = process.execPath
): InstallLookup {
  const fromPath = (env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => dir.length > 0)
    .map((dir) => ({ via: `PATH (${dir})`, file: join(dir, 'orca'), toContents: contentsFromCli }))
  const candidates = [
    { via: 'process.execPath', file: execPath, toContents: contentsFromExecutable },
    ...(env.ORCA_CLI_COMMAND ? [{ via: 'ORCA_CLI_COMMAND', file: env.ORCA_CLI_COMMAND, toContents: contentsFromCli }] : []),
    ...fromPath
  ]
  const tried: string[] = []
  for (const { via, file, toContents } of candidates) {
    const real = realpathOrNull(file)
    const contentsDir = real === null ? null : toContents(real)
    const install = contentsDir === null ? null : installAt(contentsDir)
    if (install !== null) return { install, via }
    tried.push(`${via}: ${file}`)
  }
  return { install: null, tried }
}
