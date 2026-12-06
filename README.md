# Chat Tidy

An Orca plugin that automatically hides finished bot chats from the sidebar.

- Only the sidebar row is hidden. Chats are never deleted or closed. Hidden chats keep their history and still receive mail.
- If a hidden chat becomes active again, its row is restored automatically.
- "Finished" is judged only from what Orca records. No title markers, no bot rules, no AI model calls.

This is an unofficial plugin built for the author's own Mac. It is not an official Orca (stably.ai) plugin and is not listed in Orca's official catalog. It uses internal RPCs (calls inside Orca's app) that Orca does not publish, so an Orca update can break it. Orca 1.4.284 is the only verified version. macOS only.

## When a chat gets hidden

By default, Chat Tidy sweeps all bot chats every 2 minutes. Among chats with a visible sidebar row, it hides the ones that meet both of these:

1. The bot is no longer doing anything. The agent is not replying or waiting for you, no worker is running from the chat, and no item is still open.
2. The wait time below has passed since the last activity.

An item is a work item a bot holds (`orca bot item list --bot <name>`). A finished item is one whose state is done or canceled.

| Chat | Wait time (default) |
| --- | --- |
| Read, has items, all finished | 60 minutes |
| Unread, or has no items at all | 24 hours |

Read/unread state and the time of last activity are values Orca records per chat. The wait times can be changed in settings.

Examples. Bot names and titles are fictional.

| Chat | What happens |
| --- | --- |
| `writer`'s "Fix the build". 2 items are done, read | The row disappears on the first sweep 60 minutes after the last activity. |
| A "weekly research" chat `scout` started on its own. No items, still unread | Disappears on the first sweep after 24 hours. |
| `writer`'s "Rethink the design". 1 item still open | Never hidden, no matter how many days pass. |

## What is never hidden

The following chats are never hidden, no matter how much time passes.

- The chat of the selected tab. This is the foreground tab in each workspace — one per tab group when split. Once you deselect it, later sweeps judge it by the conditions above.
- Home Chat.
- Chats of bots named in the `excludedBots` setting.
- Chats Orca records as closed.
- Chats that are not bot chats.

## Where hidden chats go, and how they come back

- Only the sidebar row disappears. The chat stays in Orca and still appears in `orca bot chats --bot <name>`.
- If there is activity after hiding, the next sweep restores the row — for example, when mail arrives and the agent replies. Restoration can take up to 2 minutes by default.
- If you want to see a chat right away, reopen it by hand in Orca's UI. A chat you reopen is not hidden again until there is new activity.
- Chats Chat Tidy did not hide are never restored by it.

## How to stop it

In Orca's Settings → Plugins → Chat Tidy, turn the `Enabled` setting OFF. It applies immediately, and the sidebar is left alone from then on. Hidden chats are not restored, so reopen the ones you need by hand.

If you only want to see what would be hidden, turn `Dry run` ON instead. Other ways of stopping are in the "Updating, reinstalling, removing" section.

---

Everything below is detailed documentation for using and investigating the plugin.

## Checking whether it is working

### Whether the plugin is running

```sh
orca plugin list
```

The plugin worker is running if you see a line like this. The plugin worker is a separate Orca process that runs Chat Tidy's code.

```text
pippirium.chat-tidy 0.3.0  running  trusted-worker
```

`pippirium.chat-tidy` is the plugin key. The commands below use this key.

### The status bar

The Chat Tidy status bar item shows the result of the latest sweep.

| Display | Meaning |
| --- | --- |
| `Chat Tidy` | Just started; no sweep yet. |
| `Chat Tidy: hid N` | The latest sweep hid N chats. 0 means the sweep ran and there was nothing to hide. The tooltip shows the number of chats, planned operations, and applied operations. |
| `Chat Tidy: dry run, N to hide` | Dry run is ON. N chats would be hidden now. The sidebar is untouched. |
| `Chat Tidy: off` | `enabled` is OFF. |
| `Chat Tidy: paused` | A hide or restore operation failed, so hiding is paused. The tooltip shows the reason. See "Behavior when broken". |
| `Chat Tidy: read failed` | The chats, items, or tabs list could not be read, so that sweep changed nothing. The next sweep retries the read. The tooltip shows the error. |
| `Chat Tidy: no CLI` | Orca's CLI was not found. Nothing is changed. If dry run is OFF, a notification is also shown. |
| `Chat Tidy: error` | The sweep failed for another reason. The tooltip shows the error. |

### Logs

```sh
orca plugin logs pippirium.chat-tidy
```

Example output. Titles and ids are fictional.

```text
2026-12-03T07:50:43.770Z info using /Applications/Orca.app/Contents (found via PATH (/opt/homebrew/bin))
2026-12-03T07:50:44.832Z info hide writer "Fix the build" (11111111-1111-4111-8111-111111111111): finished: read, 2 items all closed, idle 75 min >= 60 min
2026-12-03T07:50:44.832Z info reveal reviewer "Review the plan" (22222222-2222-4222-8222-222222222222): active since chat-tidy hid it
2026-12-03T07:50:44.832Z info sweep (apply): 57 chats, 2 planned, 2 applied
```

| Line shape | Meaning |
| --- | --- |
| `using <folder> (found via ...)` | The plugin worker started and found Orca's CLI. |
| `hide <bot> "<title>" (<id>): finished: ...` | A chat was hidden. What follows `finished:` is the reason. See "Hide conditions in detail" for the format. |
| `hide ...: finished again: ...` | A chat you reopened had new activity and met the conditions again, so it was hidden again. |
| `reveal ...: active since chat-tidy hid it` | There was activity after hiding, so the row was restored. |
| `forget ...` | A chat that became closed or disappeared from the list was removed from the record. Its row is not restored. |
| `[dry-run] would ...` | An operation that would have been performed during dry run. |
| `[paused] would ...` | An operation that would have been performed while paused. |
| `sweep (<mode>): N chats, N planned, N applied` | Summary of one sweep. Mode is one of `apply`, `dry-run`, `paused`. |
| `sweep skipped, could not read chats: ...` | The read failed, so that sweep changed nothing. |
| `hiding paused: ...` | The reason hiding paused. |
| `sweep failed: ...` | The sweep failed for another reason. |
| `status bar update failed: ...`, `notification failed: ...` | The status bar or notification could not be shown. Sweeping continues. |

### The record of hidden chats

Chats Chat Tidy has hidden are recorded in `hidden` in the following file. For each chat's session id, it holds the hiding time in milliseconds. This record is the only state Chat Tidy stores.

```text
~/Library/Application Support/orca/plugins-data/pippirium.chat-tidy/storage.json
```

### What a sweep would do right now (the dry-run script)

`scripts/dry-run.ts` shows what a sweep would do right now, without changing anything. It can be used before installing the plugin. You need a Node that can run TypeScript files directly (verified with Node 26) and Orca's CLI. Run it in Orca's terminal, or put `orca` on PATH.

```sh
git clone git@github.com:pippirium/orca-chat-tidy.git
cd orca-chat-tidy
node scripts/dry-run.ts
```

The script does not read the plugin settings; it computes with the defaults. If you have changed settings, pass the same values as options.

| Option | Meaning |
| --- | --- |
| `--wait-minutes N` | The `waitMinutes` value. |
| `--long-wait-hours N` | The `longWaitHours` value. |
| `--exclude reviewer,writer` | The `excludedBots` value. |
| `--storage <file>` | Chat Tidy's record file. When passed, chats that would be restored or forgotten are also shown. The file is only read, never written. |

Without `--storage`, it computes as if nothing has been hidden yet. To include the record after installing, run:

```sh
node scripts/dry-run.ts --storage "$HOME/Library/Application Support/orca/plugins-data/pippirium.chat-tidy/storage.json"
```

Example output. Titles and ids are fictional.

```text
Orca: /Applications/Orca.app/Contents (found via ORCA_CLI_COMMAND)
now 2026-12-03T09:41:49.736Z, waitMinutes 60, longWaitHours 24, excluded []
read: 8 CLI calls + 6 bots.chatTree + 1 session.tabs.listAll calls in 787 ms
record: 0 chats (none read)
58 chats, 9 with a visible tab, 6 with a selected tab

keep   reviewer  33333333-3333-4333-8333-333333333333  home  tab   "Home Chat"  (selected tab)
keep   writer    66666666-6666-4666-8666-666666666666  side  tab   "Draft the plan"  (selected tab)
HIDE   writer    44444444-4444-4444-8444-444444444444  side  tab   "Old task"  (finished: no items, idle 221 h >= 24 h)
keep   writer    55555555-5555-4555-8555-555555555555  side  tab   "Fix the build"  (1 open item)
```

The first 5 lines are the Orca in use, the setting values, the read counts and time, the number of record entries, and the number of chats. Then one line per chat follows. Every chat with a visible row is printed; hidden chats are printed only when they would be restored or forgotten. The columns are: operation, bot, session id, `origin` (where the chat came from; Home Chat is `home`), row presence (`tab` or `gone`), title, and reason.

| Leading word | Meaning |
| --- | --- |
| `HIDE` | Would be hidden. |
| `keep` | Would not be hidden. The parenthesized text is the reason. |
| `REVEAL` | Would be restored. |
| `forget` | Would be removed from the record. |

## Changing settings

Settings appear in Orca's Settings → Plugins → Chat Tidy. This location was verified in Orca's plugin documentation and code. It has not been opened in the actual UI (unverified).

Changing any setting makes Chat Tidy run one sweep immediately. If it is paused, the pause is also cleared.

| Key | Name in Settings | Default | Range | What changes |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | `true` | | When OFF, sweeps change nothing. The status bar shows `Chat Tidy: off`. Hidden chats are not restored. |
| `dryRun` | Dry run | `false` | | When ON, what would be hidden or restored is only written to the log; the sidebar is untouched. The status bar shows the number that would be hidden. |
| `waitMinutes` | Wait for a read chat with closed items (minutes) | `60` | 0 to 10080 | Wait time for a read chat whose items are all done or canceled. In minutes. |
| `longWaitHours` | Wait for an unread chat or one with no items (hours) | `24` | 0 to 720 | Wait time for unread chats and chats with no items. In hours. |
| `excludedBots` | Bots to leave alone | empty | up to 2000 chars | Names of bots never to hide. Separate with commas, like `reviewer, writer`. Newlines also work. |
| `sweepSeconds` | Sweep interval (seconds) | `120` | 30 to 3600 | The sweep interval, in seconds. The maximum time until a row is restored is also this value. |

With a wait time of 0, a chat is hidden on the next sweep once the other conditions are met.

## Updating, reinstalling, removing

### Updating

```sh
orca plugin update pippirium.chat-tidy
```

This moves you up to the latest commit on `main` — only when you installed with `--ref main` as in the "Installing, reinstalling" steps below.

If a new version asks for more access, the update stops with `approval_required` and the current version keeps running. In that case, approve with the `--approve` command in the output's `error.data.command`. On the author's Mac with Orca 1.4.284, this was seen only in the two cases below, once each. This is not a verified rule.

| Update | What the new version added | Approval |
| --- | --- | --- |
| 0.1.0 → 0.2.0 (reinstall) | Settings | Required. The message was `Updating 0.1.0 → 0.2.0 asks for more access: new settings.` |
| 0.2.0 → 0.3.0 (`orca plugin update`) | Nothing | Not required. The result was `approval: kept`. |

If you install without `--ref main`, you are pinned to the commit at install time. A pinned plugin does not move up; `orca plugin update` answers `pinned`. Reinstall with `--ref main`. The record of hidden chats survives a reinstall (verified in 0.1.0 → 0.2.0).

### Installing, reinstalling

Requirements:

- macOS. Chat Tidy finds Orca's CLI from the macOS app layout `Orca.app/Contents`.
- Orca 1.4.284. This is the only verified version. On newer versions, the internal RPCs may have changed and the plugin may not work. Check the version with `orca --version`.
- Git must be able to read this repository. The repository is public, so both the SSH URL and the HTTPS URL (`https://github.com/pippirium/orca-chat-tidy.git`) work. The SSH URL requires SSH authentication for some GitHub account to be set up on that Mac.

Orca does not prompt for Git credentials; it uses the Mac's own authentication, such as the SSH agent. If the repository cannot be read, installation fails with `git_auth_failed`. If the following command prints a `refs/heads/main` line, reading works.

```sh
git ls-remote git@github.com:pippirium/orca-chat-tidy.git main
```

Dry run defaults to OFF. So right after installing, the first sweep hides every chat that meets the conditions all at once. If you want to see the targets first, run the dry-run script before installing.

1. Run the following command.

   ```sh
   orca plugin install git@github.com:pippirium/orca-chat-tidy.git --ref main --json
   ```

   The command stops with exit code 3, and `error.code` is `approval_required`. Nothing is installed at this point.

2. In `error.message`, check what you grant by approving. Chat Tidy asks for the following.

   - Running its own code as a separate Node.js process on your Mac. This process has the same access rights as your user account. The execution is `trusted-worker`.
   - `storage:own`. Putting data in the plugin's own storage folder. Chat Tidy only stores the record of hidden chats.
   - `settings:own`. Reading and writing its own settings. Chat Tidy only reads.
   - `notifications:show`. Showing desktop notifications.
   - The `Chat Tidy` status bar item.

   This repository is not in Orca's official catalog, so Orca has not reviewed the code. The message says so too.

3. If the contents are acceptable, run the command shown in `error.data.command` as-is. It ends with `--approve ap1-…`. This fingerprint is bound to the plugin's version, files, and permissions, so copy it from the output each time.

After installing, verify with `orca plugin list` as in "Whether the plugin is running".

### Stopping, disabling, uninstalling

| Method | Operation | Reverting |
| --- | --- | --- |
| Turn the `enabled` setting OFF | Toggle in Settings. The plugin worker keeps running but changes nothing. | Just turn it ON again. |
| Disable the plugin | `orca plugin disable pippirium.chat-tidy` | `orca plugin enable pippirium.chat-tidy` stops with `approval_required`. Approve again with the `--approve` command in the output. |
| Uninstall | `orca plugin uninstall pippirium.chat-tidy` | Reinstall with the steps in "Installing, reinstalling". Uninstalling removes the plugin's files and approvals. Whether the record file is also removed is unverified. |

With any of these methods, hidden chats are not restored. While stopped, rows are not restored even if hidden chats become active. Reopen the chats you need by hand.

### Versions

If you come across old notes mentioning title markers, they are about 0.1.0.

| Version | Hiding judgment |
| --- | --- |
| 0.1.0 | Title markers. A chat was hidden `waitMinutes` after the bot put `[done] ` at the start of the title, or on the next sweep after `[close] `. The rule for adding markers lived in the bot's memory. |
| 0.2.0 | Orca's records. The current conditions minus the selected-tab condition. Markers are no longer read. |
| 0.3.0 | 0.2.0 plus the condition of not hiding selected tabs. Settings and permissions are the same as 0.2.0. |

The record of chats hidden by 0.1.0 is carried over unchanged into 0.2.0 and later.

## How it works

### The flow of one sweep

Every `sweepSeconds` (default 120 seconds), the plugin worker runs in this order:

1. Read. Learn the bots with `orca bot list`, then per bot read the chat states with the internal RPC `bots.chatTree` and the items with `orca bot item list`. Finally, read the tabs with the internal RPC `session.tabs.listAll` to learn which chats are selected.
2. Decide. For each chat, decide one of: hide, restore, forget, or leave alone.
3. Apply. Perform the decided operations in order and save the record.

If even one read fails, that sweep changes nothing.

### Hide conditions in detail

For each chat with a visible sidebar row, the following 8 conditions are checked top to bottom. If all are met, the chat is hidden. The first unmet condition becomes the reason for not hiding. The right column shows how the reason appears in the logs and the dry-run script.

| # | Condition | Reason when unmet |
| --- | --- | --- |
| 1 | Not the selected tab. | `selected tab` |
| 2 | Not Home Chat. Orca's `origin` is something other than `home`. | `Home Chat` |
| 3 | Orca does not record the chat as closed. | `Orca lists it as closed` |
| 4 | The bot is not in the `excludedBots` setting. | `bot <name> is excluded` |
| 5 | The agent is `idle`. `replying`, `needs-you`, and values Orca does not know are all treated as not idle. | `agent is replying`, etc. |
| 6 | No worker is running from the chat. `runningTotal` in `bots.chatTree` is 0. | `1 worker running`, etc. |
| 7 | No open items. Any state other than done and canceled — including unknown states — counts as open. | `2 open items`, etc. |
| 8 | The wait time from the table below has passed since the last activity. | `unread, idle 3 h < 24 h`, etc. |

Conditions 1 through 7 are time-independent. Condition 1 is checked first, so a selected chat's reason is `selected tab` even if it is also Home Chat or the agent is replying.

| Chat state | Wait time | Example reason when hidden |
| --- | --- | --- |
| Read, has 1 or more items, all done or canceled | `waitMinutes` minutes | `finished: read, 2 items all closed, idle 75 min >= 60 min` |
| Unread | `longWaitHours` hours | `finished: unread, idle 30 h >= 24 h` |
| Read, has no items | `longWaitHours` hours | `finished: no items, idle 221 h >= 24 h` |

Elapsed time is displayed truncated to the unit of the wait time. For a chat whose wait time is in hours, 41 minutes shows as `idle 0 h`. The judgment uses the value before truncation.

The values behind each condition come from:

- Selected tabs: the internal RPC `session.tabs.listAll` (with `{}` as the argument) reads the tabs of all workspaces. Both the tab pointed to by the tab group's `activeTabId` and a tab whose own `isActive` is true count as selected. In Orca 1.4.284, `isActive` is set only on the selected tab of the focused tab group in a workspace, so `activeTabId` is also consulted. Non-chat tabs are ignored. A chat not in the list is not treated as selected.
- Read/unread, `origin`, closed, agent state, worker count, last activity: values of the internal RPC `bots.chatTree`. The last activity is `lastActiveAt`, the same record as `lastActivityAt` in `orca bot chats`. It advances when the agent replies in the background, and does not change with Chat Tidy's hide or restore operations.
- Items: items of all bots, counted per chat. Even if another bot's item is linked to this chat, it counts.

### Restoring and forgetting

Chat Tidy records the chats it has hidden. Chats in the record are handled as follows.

| Chat state | Operation | Log and dry-run display |
| --- | --- | --- |
| Row not visible. Activity since hiding | Restored. Removed from the record. | `reveal ...: active since chat-tidy hid it` |
| Row not visible. No activity since hiding | Nothing. | None |
| Row visible (you reopened it). No activity since hiding | Nothing. | `keep ... (reopened after chat-tidy hid it, no activity since)` |
| Row visible. Activity since hiding | Judged by "Hide conditions in detail". If met, hidden again. | `hide ...: finished again: ...` |
| Orca records it as closed, or it is gone from the list | Removed from the record. The row is not restored. | `forget ...` |

- A restored chat leaves the record and is treated like any other chat. If it meets the conditions again, it is hidden again.
- Even if you add a bot to `excludedBots` after hiding one of its chats, the chat is still restored when there is activity.
- While you have a reopened chat selected, condition 1 keeps it from being hidden again.
- Restoring does not switch the screen to that chat. Verified once in 0.1.0. Not verified in 0.2.0 and later.
- Orca does not restore hidden rows by itself. Even when a reply arrives, the row stays hidden until the next sweep.
- Chats not in the record are never restored. Chats closed by you or by another mechanism are left untouched.
- While `enabled` is OFF, while dry run is ON, and while paused, restore operations are not performed either.

### Internal RPCs

Chat Tidy calls 4 of Orca's internal RPCs. None of them is an API Orca publishes, so they can change or disappear with Orca updates. The calls go through the same RuntimeClient as Orca's CLI. RuntimeClient is loaded from `Orca.app/Contents/Resources/app.asar.unpacked/out/cli/runtime/client.js`.

| Internal RPC | Use | On failure |
| --- | --- | --- |
| `bots.chatTree` | Reads the state of chats per bot. Read-only. | That sweep changes nothing. |
| `session.tabs.listAll` | Reads the tabs of all workspaces. Called once per sweep, after reading chats and items. Read-only. | That sweep changes nothing. |
| `agentSession.close` | Removes a chat's row from the sidebar. | Pauses. |
| `agentSession.reveal` | Restores a chat's row to the sidebar. | Pauses. |

The plugin uses only the plugin API, `orca bot list` and `orca bot item list`, and these 4 internal RPCs against Orca.

### Behavior when broken

In the following cases, the failure is treated as a read failure: that sweep changes nothing, the status bar shows `Chat Tidy: read failed`, and the next sweep retries. No notification is shown.

- Any of `orca bot list`, `orca bot item list`, `bots.chatTree`, `session.tabs.listAll` fails.
- The shape of an answer differs from what is expected — for example, a chat tab lacks `sessionId` or `isActive`. `tabGroups` being omitted for a workspace with no tabs is within expectations.
- The number of items read does not match the count Orca returns. This happens when items change while being read.
- RuntimeClient cannot be loaded.

If even one hide or restore operation fails, Chat Tidy pauses.

- The rest of that sweep's operations are abandoned. Operations already performed before the failure remain in effect.
- Until some setting is changed, the sidebar is not touched. Sweeps continue, and the operations that would have been performed are written to the log as `[paused] would ...`.
- The status bar shows `Chat Tidy: paused`.
- A desktop notification "Chat Tidy stopped hiding chats" is shown — only once while the plugin worker is running.

The notification says retrying also works by restarting Orca. However, whether Chat Tidy starts automatically after an Orca restart is unverified.

### Load

Chat Tidy does not call an AI model and uses no tokens.

The load of one sweep was as follows, measured with the 0.3.0 dry-run script, with 6 bots, 58 chats, and 29 workspaces:

- 8 CLI calls, 6 `bots.chatTree` calls, and 1 `session.tabs.listAll` call.
- 0.72 to 0.87 seconds overall (3 runs).
- One `session.tabs.listAll` call took 34 ms on the first call including connection, and about 2 ms afterwards. The answer was about 80 KB.

Items are read 100 per page. Every additional 100 items adds one CLI call.

### Chats with no turns can come back when renamed

A chat with no turns is one where the agent has never been asked anything. For this kind of chat, renaming advances the last activity. For chats that have had a turn, renaming does not. This was verified during 0.1.0 work by comparing `lastActivityAt` in `orca bot chats` before and after renaming.

- For 4 untitled chats with no turns of one bot, the last activity advanced to the time of renaming.
- For 2 chats with turns, renamed at the same time, the last activity did not change.

So if you rename a no-turn chat that Chat Tidy hid, the rename counts as activity and the next sweep should restore it. The restoration scene itself has not been observed (unverified).

## Verified on a real machine, and not yet

### Verified

Verified on the author's Mac with Orca 1.4.284.

| Version | What was verified | How |
| --- | --- | --- |
| 0.1.0 | Restoring does not switch the screen to the chat. | Observed once on screen. |
| 0.1.0, 0.2.0 | The last activity advances with background replies, and does not change with hide or restore operations. Orca does not restore rows by itself even when a reply arrives. | Read the values and the sidebar before and after operations. |
| 0.2.0 | A chat with no items was hidden after `longWaitHours`. | Log `2026-12-03T07:50:44.832Z`: `finished: no items, idle 221 h >= 24 h` |
| 0.2.0 | A chat with activity after hiding was restored. | Same timestamp's log: `reveal ...: active since chat-tidy hid it` |
| 0.2.0 | A read chat with all items closed was hidden after `waitMinutes`. | Log `2026-12-03T09:23:35.844Z`: `finished: read, 2 items all closed, idle 61 min >= 60 min` |
| 0.3.0 | Updating from 0.2.0 did not ask for approval. | The result of `orca plugin update` was `approval: kept` (once). |
| 0.3.0 | Runs inside a real plugin worker. | The sweeps at `2026-12-03T09:49:13Z` and `09:51:14Z` after the update finished without read failures. |
| 0.3.0 | Row presence in `bots.chatTree` matches the chat tabs of `session.tabs.listAll`. | Matched for all 58 chats (9 with rows, 49 without). |
| 0.3.0 | In a split workspace, `isActive` is set only on the selected tab of the focused tab group. | Observed with terminal tabs. File and browser tabs were verified in Orca's code. |

The verification records are in `~/claude-work/2026-12-03-orca-chat-close/` on the author's Mac. They are not in the repository.

### Unverified

- That a selected chat meeting all other conditions actually stays visible on a real machine. Verified only in tests.
- A scene where a chat's tabs are split across two groups in a split workspace. Only fake test data and observation with terminal tabs.
- Behavior when `session.tabs.listAll` does not have all tabs yet, such as right after Orca starts. Chats missing from the list are not treated as selected, so a selected chat could be hidden (conjecture).
- The treatment of selected tabs when there are two or more Orca windows.
- Whether Chat Tidy starts automatically after an Orca restart.
- Behavior when you select a chat in the gap between a sweep reading the tabs and hiding it. It is believed to be hidden in that sweep. Tabs are read at the end of the read phase, so the gap should be less than a second.
- Behavior with chats coming from Slack, GitHub, Linear, or automation. They are not Home Chat, so they are hidden when the conditions are met. No such chat exists yet.
- Whether opening a chat in the UI marks it as read.
- Whether opening a chat in the UI counts as activity.
- Behavior when items change mid-sweep. Verified only with fake test data.
- That restoring does not switch the screen, in 0.2.0 and later.
- The scene of a hidden no-turn chat coming back when renamed.
- Whether uninstalling removes the record file.
- Where in the Settings UI Chat Tidy's settings appear. Verified only in Orca's plugin documentation and code.
- The behavior of the internal RPCs on versions newer than Orca 1.4.284.

## The code

Type checking, manifest validation, and tests run with these commands:

```sh
npm ci
orca plugin types .
npm run typecheck
orca plugin validate . --json
orca plugin test .
```

- `npm ci` installs TypeScript and `@types/node`. Do not remove `bin-links=false` from `.npmrc`. If there are symlinks in `node_modules/.bin`, `orca plugin validate` fails with `plugin_invalid`.
- `orca plugin types .` writes Orca's type definitions to `.orca/types`. `tsconfig.json` reads them. `.orca/` and `node_modules/` are not tracked by Git.
- `orca plugin test .` runs `src/*.test.ts` with Node's test runner. It does not connect to the Orca app.

| File | Role |
| --- | --- |
| `orca-plugin.json` | The manifest. Declares permissions, the status bar item, and the settings with their defaults. |
| `src/worker.ts` | The entry point. Runs sweeps every `sweepSeconds` and handles the status bar, logs, notifications, and pausing. |
| `src/sweep.ts` | One sweep. Reads, plans, applies the diff, and saves the record. Applies operations in order and stops at the first failure. |
| `src/plan.ts` | The rules. Decides per chat: hide, restore, forget, or leave alone. Does no I/O. |
| `src/orca-edges.ts` | The only code that talks to Orca outside the plugin API. Calls the CLI and the 4 internal RPCs. |
| `src/orca-install.ts` | Finds Orca's CLI and RuntimeClient from running processes. Only supports the macOS app layout. |
| `src/parse.ts` | Converts values coming from the CLI, RPCs, settings, and the record into typed values. Deciding selected chats from the tab list is also here. The settings defaults `DEFAULT_SETTINGS` are here too. |
| `src/types.ts` | Shared types. |
| `scripts/dry-run.ts` | The dry-run script. |
| `src/plan.test.ts` | Verifies each rule condition, selected tabs, the boundaries of the two wait times, and the per-chat operations. |
| `src/sweep.test.ts` | Verifies that read failures change nothing, that hiding times are recorded, and that dry run and selected tabs change nothing. |
| `src/orca-edges.test.ts` | With fake CLI and RPCs, verifies item pagination, count reconciliation, the marking of selected chats, and read failures. Also verifies that sweeps change nothing when the tab list cannot be read or has the wrong shape. |
| `src/parse.test.ts` | Verifies reading of `bots.chatTree`, `session.tabs.listAll`, item pages, and 0.1.0 records. Also verifies that a split workspace yields 2 selected chats. |
| `src/settings.test.ts` | Verifies that the manifest defaults match `DEFAULT_SETTINGS`. |
| `src/worker.test.ts` | Verifies that the worker loads the way Orca loads it, and that when OFF it only changes the status bar text. |

## License

Apache License 2.0. See `LICENSE`.
