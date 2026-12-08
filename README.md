# Chat Tidy

An Orca plugin that tells you which bot chats are finished, so you can close them from the sidebar.

- Read-only. Chat Tidy never hides, closes, or changes a chat. It counts the finished chats in the status bar, names them in the tooltip, and logs them. You close them yourself.
- "Finished" is judged only from what Orca's supported `orca` CLI reports. No title markers, no bot rules, no AI model calls.
- It uses only Orca's public plugin API and the supported `orca` CLI. It does not load Orca's internal modules or call internal RPCs.

This is an unofficial plugin. It is not an official Orca (stably.ai) plugin. macOS only.

### Changed in 0.4.0

Up to 0.3.0, Chat Tidy hid finished chats by itself. To do that it loaded Orca's internal `RuntimeClient` and called internal RPCs (`agentSession.close`, `agentSession.reveal`, `bots.chatTree`, `session.tabs.listAll`). Orca's plugin directory does not allow that, and Orca has no public API for hiding or showing a bot chat, so 0.4.0 removes all of it ([#1](https://github.com/pippirium/orca-chat-tidy/issues/1)).

- Chat Tidy no longer hides or restores chats. It only reports the ones that are finished.
- The `dryRun` setting is gone; there is nothing left to dry-run.
- Chats hidden by 0.3.0 or earlier stay hidden. Chat Tidy no longer restores them; reopen the ones you need by hand. The old record of hidden chats (`hidden` in `~/Library/Application Support/orca/plugins-data/pippirium.chat-tidy/storage.json`) is no longer read, and you can delete it.
- The selected-tab, read/unread and running-worker conditions are gone, because the public CLI does not report them. See "When a chat counts as finished".

If Orca publishes an API for hiding bot chats, automatic hiding may come back on top of it.

## When a chat counts as finished

By default, Chat Tidy checks all bot chats every 2 minutes. Among the chats that are open in Orca, it counts the ones that meet both of these:

1. The bot is no longer doing anything. The agent's state is `done`, and no item is still open.
2. The wait time below has passed since the last activity.

An item is a work item a bot holds (`orca bot item list --bot <name>`). A closed item is one whose state is done or canceled.

| Chat | Wait time (default) |
| --- | --- |
| Has items, all closed | 60 minutes |
| Has no items at all | 24 hours |

The wait times can be changed in settings.

These chats are never counted:

- Home Chats.
- Chats Orca lists as closed.
- Chats of bots named in the `excludedBots` setting.
- Chats that are not bot chats.
- Chats that are not open in Orca (not listed by `orca agent list`). They have no row to close.

## What you see

### The status bar

| Display | Meaning |
| --- | --- |
| `Chat Tidy` | Just started; no sweep yet. |
| `Chat Tidy: N finished` | N open chats are finished. The tooltip names up to 10 of them as `<bot> "<title>"`. |
| `Chat Tidy: off` | `enabled` is OFF. |
| `Chat Tidy: read failed` | The bots, chats, items or agents could not be read. The next sweep retries. The tooltip shows the error. |
| `Chat Tidy: no CLI` | Orca's CLI was not found. |
| `Chat Tidy: error` | The sweep failed for another reason. The tooltip shows the error. |

### Logs

```sh
orca plugin logs pippirium.chat-tidy
```

Example output. Titles and ids are fictional.

```text
2026-12-08T07:50:43.770Z info using /Applications/Orca.app/Contents (found via process.execPath)
2026-12-08T07:50:44.832Z info finished writer "Fix the build" (11111111-1111-4111-8111-111111111111): 2 items all closed, idle 75 min >= 60 min
2026-12-08T07:50:44.832Z info sweep: 57 chats, 9 open, 1 finished
```

| Line shape | Meaning |
| --- | --- |
| `using <folder> (found via ...)` | The plugin worker started and found Orca's CLI. |
| `finished <bot> "<title>" (<id>): ...` | A chat became finished. Logged once, on the first sweep that finds it finished. |
| `sweep: N chats, N open, N finished` | Summary of one sweep. |
| `sweep skipped, could not read chats: ...` | A read failed, so that sweep judged nothing. |
| `sweep failed: ...` | The sweep failed for another reason. |

### The report script

`scripts/report.ts` prints what a sweep finds right now, with the reason for every open chat. It can be used without installing the plugin. You need a Node that can run TypeScript files directly (verified with Node 22.23) and Orca's CLI. Run it in Orca's terminal, or put `orca` on PATH.

```sh
git clone https://github.com/pippirium/orca-chat-tidy.git
cd orca-chat-tidy
node scripts/report.ts [--wait-minutes N] [--long-wait-hours N] [--exclude reviewer,writer]
```

The script does not read the plugin settings; pass the same values as options if you changed them.

```text
Orca: /Applications/Orca.app/Contents (found via ORCA_CLI_COMMAND)
now 2026-12-08T09:41:49.736Z, waitMinutes 60, longWaitHours 24, excluded []
read: 14 CLI calls in 790 ms
58 chats, 4 open, 1 finished

keep  reviewer  33333333-3333-4333-8333-333333333333  "Home"  (Home Chat)
DONE  writer    44444444-4444-4444-8444-444444444444  "Old task"  (no items, idle 221 h >= 24 h)
keep  writer    55555555-5555-4555-8555-555555555555  "Fix the build"  (1 open item)
keep  writer    66666666-6666-4666-8666-666666666666  "Draft the plan"  (agent is replying)
```

## Settings

Settings appear in Orca's Settings → Plugins → Chat Tidy. Changing any setting runs one sweep immediately.

| Key | Name in Settings | Default | Range | What changes |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | `true` | | When OFF, nothing is read. The status bar shows `Chat Tidy: off`. |
| `waitMinutes` | Wait for a chat whose items are all closed (minutes) | `60` | 0 to 10080 | Wait time for a chat whose items are all done or canceled. |
| `longWaitHours` | Wait for a chat with no items (hours) | `24` | 0 to 720 | Wait time for a chat that never had an item. |
| `excludedBots` | Bots to leave alone | empty | up to 2000 chars | Names of bots whose chats are never counted. Separate with commas or newlines. |
| `sweepSeconds` | Sweep interval (seconds) | `120` | 30 to 3600 | The check interval. |

## Installing, updating, removing

Requirements: macOS (Chat Tidy finds Orca's CLI from the app layout `Orca.app/Contents`), and an Orca whose CLI has `bot list`, `bot chats`, `bot item list` and `agent list` with `--json`.

```sh
orca plugin install https://github.com/pippirium/orca-chat-tidy.git --ref main --json
```

The command stops with `approval_required` and lists what you grant. Chat Tidy asks for:

- Running its own code as a separate Node.js process on your Mac (`trusted-worker`). It uses this to run the `orca` CLI.
- `settings:own`. Reading its own settings.
- The `Chat Tidy` status bar item.

If that is acceptable, run the command in `error.data.command` (it ends with `--approve ap1-…`).

| Task | Command |
| --- | --- |
| Update | `orca plugin update pippirium.chat-tidy` |
| Disable | `orca plugin disable pippirium.chat-tidy` |
| Uninstall | `orca plugin uninstall pippirium.chat-tidy` |

### Versions

| Version | What it does |
| --- | --- |
| 0.1.0 | Hid chats by title markers (`[done] `, `[close] `), through internal RPCs. |
| 0.2.0 | Hid chats judged from Orca's records, through internal RPCs. |
| 0.3.0 | 0.2.0 plus never hiding the selected tab. |
| 0.4.0 | Read-only. Reports finished chats using only the public plugin API and the supported `orca` CLI. |

## How it works

Every `sweepSeconds`, the plugin worker:

1. Reads, through the `orca` CLI only: the bots (`orca bot list --json`); per bot, its chats (`orca bot chats --bot <name> --json`) and items (`orca bot item list --bot <name> --all --json`, 100 a page); then the open agents (`orca agent list --json`).
2. Judges each open chat, top to bottom. The first unmet condition is the reason it is kept:

   | # | Condition | Reason when unmet |
   | --- | --- | --- |
   | 1 | Not a Home Chat (`home` in `orca bot chats`). | `Home Chat` |
   | 2 | Orca does not list it as closed (`closed` in `orca bot chats`). | `Orca lists it as closed` |
   | 3 | The bot is not in `excludedBots`. | `bot <name> is excluded` |
   | 4 | The agent's state in `orca agent list` is `done`. `working` reads as `replying`; `blocked` and `waiting` as `needs-you`; anything else as `unknown`. | `agent is replying`, etc. |
   | 5 | No open item. Any state other than done and canceled, including unknown states, counts as open. | `2 open items`, etc. |
   | 6 | The wait time has passed since the last activity. The last activity is the later of `lastActivityAt` in `orca bot chats` and `updatedAt` in `orca agent list`. | `no items, idle 3 h < 24 h`, etc. |

3. Shows the result in the status bar and the log. Nothing in Orca is changed.

If any read fails, or an answer does not have the expected shape, that sweep judges nothing and the status bar shows `Chat Tidy: read failed`.

### What the public CLI cannot tell

- Which tab is selected. A finished chat you are looking at is still counted.
- Whether a chat is read or unread. 0.3.0 waited `longWaitHours` for an unread chat; 0.4.0 uses the item count alone.
- Whether a worker is running from the chat. A chat whose agent is `done` while a worker it started is still running can be counted. Open items usually cover that work.

## Verified, and not yet

Verified on the author's Mac with Orca 1.4.281:

- The four CLI commands answer in the shapes `src/parse.ts` reads, and `node scripts/report.ts` reads them end to end (only Home Chats were open, so no chat was counted).

Not yet verified:

- 0.4.0 running inside a real plugin worker.
- A finished side chat counted on a real machine. Verified only in tests.
- Whether a chat hidden from the sidebar is still listed by `orca agent list`. Chat Tidy assumes it is not, so such a chat is not counted.

## The code

```sh
npm ci
orca plugin types .
npm run typecheck
orca plugin validate . --json
orca plugin test .
```

- Do not remove `bin-links=false` from `.npmrc`. If there are symlinks in `node_modules/.bin`, `orca plugin validate` fails with `plugin_invalid`.
- `.orca/` and `node_modules/` are not tracked by Git.

| File | Role |
| --- | --- |
| `orca-plugin.json` | The manifest: permissions, the status bar item, and the settings with their defaults. |
| `src/worker.ts` | The entry point. Runs sweeps every `sweepSeconds` and handles the status bar and logs. |
| `src/sweep.ts` | One sweep: read, then judge. |
| `src/plan.ts` | The rules. Judges each open chat. Does no I/O. |
| `src/orca-edges.ts` | The only code that talks to Orca outside the plugin API. Runs the `orca` CLI, read-only. |
| `src/orca-install.ts` | Finds Orca's CLI from the running process. macOS app layout only. |
| `src/parse.ts` | Turns CLI answers and settings into typed values. `DEFAULT_SETTINGS` is here. |
| `src/types.ts` | Shared types. |
| `scripts/report.ts` | The report script. |
| `src/*.test.ts` | Tests for the rules, the CLI answers, the reads, the sweep, the settings defaults and the worker. |

## License

Apache License 2.0. See `LICENSE`.
