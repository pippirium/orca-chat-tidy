import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { DEFAULT_SETTINGS, parseSettings } from './parse.ts'

/** Each `contributes.settings` entry's key and default, as Orca shows them in Settings. */
const manifestDefaults = (): Record<string, unknown> => {
  const manifest: unknown = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  const settings = (manifest as { contributes?: { settings?: unknown } }).contributes?.settings
  if (!Array.isArray(settings)) throw new Error('orca-plugin.json has no contributes.settings array')
  return Object.fromEntries(
    settings.map((entry: unknown) => {
      const { key, default: value } = entry as { key?: unknown; default?: unknown }
      if (typeof key !== 'string') throw new Error(`a setting has no key: ${JSON.stringify(entry)}`)
      return [key, value]
    })
  )
}

test('the manifest declares a default for exactly the settings DEFAULT_SETTINGS has', () => {
  const defaults = manifestDefaults()
  assert.deepEqual(Object.keys(defaults).sort(), Object.keys(DEFAULT_SETTINGS).sort())
  for (const [key, value] of Object.entries(defaults)) assert.notEqual(value, undefined, `${key} has no default`)
})

test('the manifest defaults read as DEFAULT_SETTINGS', () => {
  assert.deepEqual(parseSettings(manifestDefaults()), DEFAULT_SETTINGS)
})
