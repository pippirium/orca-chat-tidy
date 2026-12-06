# Chat Tidy

終わった bot のチャットを、Orca のサイドバーから自動で隠すプラグインです。

- 隠すのはサイドバーの行だけです。チャットを削除も終了もしません。隠れたチャットも履歴を持ったまま残り、メールも受け取ります。
- 隠れたチャットに動きがあれば、自動で行を戻します。
- 終わったかどうかは、Orca が記録している状態だけで決めます。題名の印も bot のルールも使いません。AI モデルも呼びません。

個人が自分の Mac 用に作った、非公式のプラグインです。Orca（stably.ai）の公式プラグインではなく、Orca の公式カタログにも載っていません。Orca が公開していない内部 RPC（Orca のアプリ内部の呼び出し）を使うので、Orca を更新すると動かなくなることがあります。確かめた Orca は 1.4.284 だけです。macOS だけに対応します。

## いつ隠れるか

Chat Tidy は既定で 2 分ごとに、すべての bot のチャットを見回ります。サイドバーに行が出ているチャットのうち、次の 2 つがそろったものの行を隠します。

1. bot がもう何もしていない。エージェントが返信中でも対応待ちでもなく、そのチャットから動かしている worker がなく、終わっていない item もない。
2. 最後の動きから、下の待ち時間がたった。

item は bot が持つ作業項目です（`orca bot item list --bot <名前>`）。終わった item とは、状態が done か canceled のものです。

| チャット | 待ち時間（既定） |
| --- | --- |
| 既読で、item があり、すべて終わっている | 60 分 |
| 未読、または item が 1 つもない | 24 時間 |

既読か未読か、最後の動きがいつかは、Orca がチャットごとに記録している値です。待ち時間は設定で変えられます。

例です。bot の名前と題名は架空です。

| チャット | どうなるか |
| --- | --- |
| `writer` の「ビルドを直す」。item 2 つが done で、既読 | 最後の動きから 60 分たった後の見回りで、行が消えます。 |
| `scout` が自分で始めた「週次の調査」。item はなく、未読のまま | 24 時間たった後の見回りで消えます。 |
| `writer` の「設計を見直す」。item が 1 つ開いたまま | 何日たっても消えません。 |

## 隠さないもの

次のチャットは、どれだけ時間がたっても隠しません。

- 選択中のタブのチャット。各ワークスペースでいま前に出ているタブで、分割していればタブグループごとに 1 つずつあります。選択を外すと、次の見回りから上の条件で判断します。
- Home Chat。
- 設定 `excludedBots` に名前を入れた bot のチャット。
- Orca が closed と記録しているチャット。
- bot ではないチャット。

## 隠れたチャットの行方と戻り方

- 消えるのはサイドバーの行だけです。チャットは Orca に残り、`orca bot chats --bot <名前>` の一覧にも出ます。
- 隠れた後に動きがあれば、次の見回りで行を戻します。たとえば、メールが届いてエージェントが返信したときです。戻るまで、既定で最大 2 分かかります。
- すぐ見たいときは、Orca の画面で手で開き直します。開き直したチャットは、新しい動きがあるまで隠しません。
- Chat Tidy が隠していないチャットは戻しません。

## 止めるには

Orca の Settings → Plugins → Chat Tidy で、設定 `Enabled` を OFF にします。すぐに反映し、それからはサイドバーを変えません。隠したチャットは戻らないので、必要なものは手で開き直します。

何が隠れるかを見るだけにしたいときは、代わりに `Dry run` を ON にします。ほかの止め方は「更新する、入れ直す、外す」の節にあります。

---

ここから下は、使うときと調べるときのための詳しい説明です。

## 動いているかを見る

### プラグインが動いているか

```sh
orca plugin list
```

次の行が出れば、プラグインの worker が動いています。プラグインの worker は、Chat Tidy のコードを動かす Orca の別プロセスです。

```text
pippirium.chat-tidy 0.3.0  running  trusted-worker
```

`pippirium.chat-tidy` はプラグインのキーです。以下のコマンドは、このキーを使います。

### ステータスバー

ステータスバーの Chat Tidy の項目に、直前の見回りの結果が出ます。

| 表示 | 意味 |
| --- | --- |
| `Chat Tidy` | 起動した直後で、まだ見回っていません。 |
| `Chat Tidy: hid N` | 直前の見回りで N 件を隠しました。0 なら、見回りは動いていて、隠すものがなかったということです。ツールチップに、チャットの数、予定した操作の数、実行した操作の数が出ます。 |
| `Chat Tidy: dry run, N to hide` | Dry run が ON です。いま隠すなら N 件です。サイドバーは変えていません。 |
| `Chat Tidy: off` | `enabled` が OFF です。 |
| `Chat Tidy: paused` | 隠す操作か戻す操作が失敗したので、停止しています。ツールチップに理由が出ます。停止は「壊れたときの動き」に書きました。 |
| `Chat Tidy: read failed` | チャット、item、タブの一覧のどれかを読めなかったので、その見回りでは何も変えていません。次の見回りで読み直します。ツールチップにエラーが出ます。 |
| `Chat Tidy: no CLI` | Orca の CLI が見つかりません。何も変えません。Dry run が OFF なら、通知も出します。 |
| `Chat Tidy: error` | ほかの理由で見回りが失敗しました。ツールチップにエラーが出ます。 |

### ログ

```sh
orca plugin logs pippirium.chat-tidy
```

出力の例です。題名と id は架空です。

```text
2026-12-03T07:50:43.770Z info using /Applications/Orca.app/Contents (found via PATH (/opt/homebrew/bin))
2026-12-03T07:50:44.832Z info hide writer "Fix the build" (11111111-1111-4111-8111-111111111111): finished: read, 2 items all closed, idle 75 min >= 60 min
2026-12-03T07:50:44.832Z info reveal reviewer "Review the plan" (22222222-2222-4222-8222-222222222222): active since chat-tidy hid it
2026-12-03T07:50:44.832Z info sweep (apply): 57 chats, 2 planned, 2 applied
```

| 行の形 | 意味 |
| --- | --- |
| `using <フォルダ> (found via ...)` | プラグインの worker が起動し、Orca の CLI を見つけました。 |
| `hide <bot> "<題名>" (<id>): finished: ...` | チャットを隠しました。`finished:` の後が理由です。書き方は「隠す条件の詳細」にあります。 |
| `hide ...: finished again: ...` | 手で開き直したチャットに動きがあり、また条件を満たしたので隠しました。 |
| `reveal ...: active since chat-tidy hid it` | 隠した後に動きがあったので、戻しました。 |
| `forget ...` | closed になったチャットか、一覧から消えたチャットを、記録から外しました。行は戻しません。 |
| `[dry-run] would ...` | Dry run の間に、するはずだった操作です。 |
| `[paused] would ...` | 停止中に、するはずだった操作です。 |
| `sweep (<mode>): N chats, N planned, N applied` | 見回り 1 回の要約です。mode は `apply`、`dry-run`、`paused` のどれかです。 |
| `sweep skipped, could not read chats: ...` | 読み取りに失敗したので、その見回りでは何も変えていません。 |
| `hiding paused: ...` | 停止した理由です。 |
| `sweep failed: ...` | ほかの理由で見回りが失敗しました。 |
| `status bar update failed: ...`、`notification failed: ...` | ステータスバーか通知を出せませんでした。見回りは続けます。 |

### 隠したチャットの記録

Chat Tidy が隠したチャットは、次のファイルの `hidden` に記録します。チャットの session id ごとに、隠した時刻をミリ秒で持ちます。Chat Tidy が保存する状態は、この記録だけです。

```text
~/Library/Application Support/orca/plugins-data/pippirium.chat-tidy/storage.json
```

### いま見回ったら何をするか（dry-run スクリプト）

`scripts/dry-run.ts` は、いま見回ったら何をするかを、何も変えずに表示します。プラグインを入れる前にも使えます。TypeScript のファイルをそのまま実行できる Node（Node 26 で確認）と、Orca の CLI が要ります。Orca のターミナルで実行するか、`orca` に PATH を通しておきます。

```sh
git clone git@github.com:pippirium/orca-chat-tidy.git
cd orca-chat-tidy
node scripts/dry-run.ts
```

スクリプトはプラグインの設定を読まず、既定値で計算します。設定を変えているときは、同じ値をオプションで渡します。

| オプション | 意味 |
| --- | --- |
| `--wait-minutes N` | `waitMinutes` の値です。 |
| `--long-wait-hours N` | `longWaitHours` の値です。 |
| `--exclude reviewer,writer` | `excludedBots` の値です。 |
| `--storage <ファイル>` | Chat Tidy の記録ファイルです。渡すと、戻すチャットと記録から外すチャットも表示します。ファイルは読むだけで、書き込みません。 |

`--storage` を渡さないときは、まだ何も隠していないものとして計算します。入れた後に記録も含めて見るときは、次のように実行します。

```sh
node scripts/dry-run.ts --storage "$HOME/Library/Application Support/orca/plugins-data/pippirium.chat-tidy/storage.json"
```

出力の例です。題名と id は架空です。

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

最初の 5 行は、使った Orca、設定の値、読み取りの回数と時間、記録の件数、チャットの数です。その後に、チャットごとに 1 行を出します。行が出ているチャットはすべて出し、隠れているチャットは、戻すか記録から外すときだけ出します。列は、操作、bot、session id、`origin`（チャットの出どころ。Home Chat は `home`）、行の有無（`tab` か `gone`）、題名、理由の順です。

| 先頭の語 | 意味 |
| --- | --- |
| `HIDE` | 隠します。 |
| `keep` | 隠しません。括弧の中が理由です。 |
| `REVEAL` | 戻します。 |
| `forget` | 記録から外します。 |

## 設定を変える

設定は Orca の Settings → Plugins → Chat Tidy に出ます。この場所は Orca のプラグイン資料とコードで確かめました。画面では開いていません（未確認）。

どれかを変えると、Chat Tidy はすぐに見回りを 1 回します。停止中なら、停止も解けます。

| キー | Settings での名前 | 既定 | 範囲 | 変わること |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | `true` | | OFF にすると、見回りで何も変えません。ステータスバーに `Chat Tidy: off` と出ます。隠したチャットは戻しません。 |
| `dryRun` | Dry run | `false` | | ON にすると、隠すものと戻すものをログに書くだけで、サイドバーは変えません。ステータスバーに、隠すはずの数が出ます。 |
| `waitMinutes` | Wait for a read chat with closed items (minutes) | `60` | 0 から 10080 | 既読で、item がすべて done か canceled のチャットの待ち時間です。単位は分です。 |
| `longWaitHours` | Wait for an unread chat or one with no items (hours) | `24` | 0 から 720 | 未読のチャットと、item がないチャットの待ち時間です。単位は時間です。 |
| `excludedBots` | Bots to leave alone | 空 | 2000 文字まで | 隠さない bot の名前です。`reviewer, writer` のようにカンマで区切ります。改行で区切っても読みます。 |
| `sweepSeconds` | Sweep interval (seconds) | `120` | 30 から 3600 | 見回りの間隔です。単位は秒です。戻るまでの最大の時間も、この値になります。 |

待ち時間を 0 にすると、ほかの条件がそろった次の見回りで隠します。

## 更新する、入れ直す、外す

### 更新する

```sh
orca plugin update pippirium.chat-tidy
```

`main` の最新のコミットに上がります。下の「入れる、入れ直す」の手順どおり、`--ref main` を付けて入れたときだけです。

新しい版が求めるアクセスが増えると、更新は `approval_required` で止まり、今の版が動き続けます。そのときは、出力の `error.data.command` にある `--approve` 付きのコマンドで承認します。作者の Mac の Orca 1.4.284 で見たのは次の 2 回だけで、それぞれ 1 回きりです。規則として確かめたものではありません。

| 更新 | 新しい版が足したもの | 承認 |
| --- | --- | --- |
| 0.1.0 → 0.2.0（入れ直し） | 設定 | 求められました。メッセージは `Updating 0.1.0 → 0.2.0 asks for more access: new settings.` でした。 |
| 0.2.0 → 0.3.0（`orca plugin update`） | なし | 求められませんでした。結果は `approval: kept` でした。 |

`--ref main` を付けずに入れると、入れた時点のコミットに固定されます。固定されたプラグインは、`orca plugin update` が `pinned` と答えて上がりません。`--ref main` を付けて入れ直します。入れ直しても、隠したチャットの記録は残ります（0.1.0 → 0.2.0 で確認）。

### 入れる、入れ直す

必要なもの:

- macOS。Chat Tidy は、macOS のアプリの構成 `Orca.app/Contents` から Orca の CLI を探します。
- Orca 1.4.284。確かめたのはこの版だけです。新しい版では、内部 RPC が変わって動かないことがあります。版は `orca --version` で確かめます。
- Git がこのリポジトリを読めること。このリポジトリは公開なので、SSH の URL でも HTTPS の URL（`https://github.com/pippirium/orca-chat-tidy.git`）でも読めます。SSH の URL は、GitHub のどれかのアカウントの SSH 認証がその Mac に通っていることが必要です。

Orca は Git の認証を入力で求めず、SSH agent などのその Mac の認証をそのまま使います。読めないときは、導入が `git_auth_failed` で失敗します。次のコマンドが `refs/heads/main` の行を出せば、読めます。

```sh
git ls-remote git@github.com:pippirium/orca-chat-tidy.git main
```

Dry run の既定は OFF です。そのため、入れた直後の最初の見回りで、条件を満たすチャットがまとめて隠れます。先に対象を見たいときは、入れる前に dry-run スクリプトを実行します。

1. 次のコマンドを実行します。

   ```sh
   orca plugin install git@github.com:pippirium/orca-chat-tidy.git --ref main --json
   ```

   コマンドは exit code 3 で止まり、`error.code` は `approval_required` になります。この時点では、まだ何も入っていません。

2. `error.message` で、承認すると与えるものを確かめます。Chat Tidy が求めるのは次のとおりです。

   - 自分のコードを、あなたの Mac で別の Node.js プロセスとして動かすこと。このプロセスは、あなたのユーザーアカウントと同じアクセス権を持ちます。execution は `trusted-worker` です。
   - `storage:own`。プラグイン専用の保存フォルダにデータを置きます。Chat Tidy は、隠したチャットの記録だけを置きます。
   - `settings:own`。自分の設定を読み書きします。Chat Tidy は読むだけです。
   - `notifications:show`。デスクトップ通知を出します。
   - ステータスバーの項目 `Chat Tidy`。

   このリポジトリは Orca の公式カタログに載っていないので、Orca はコードを確かめていません。メッセージにもそう出ます。

3. 内容に問題がなければ、`error.data.command` に出るコマンドをそのまま実行します。末尾に `--approve ap1-…` が付いています。この fingerprint は、プラグインの版、ファイル、権限に結びついているので、毎回出力からコピーします。

入れた後は、「プラグインが動いているか」の `orca plugin list` で確かめます。

### 止める、無効にする、削除する

| やり方 | 操作 | 元に戻すとき |
| --- | --- | --- |
| 設定 `enabled` を OFF にする | Settings で切り替えます。プラグインの worker は動き続け、何も変えません。 | ON に戻すだけです。 |
| プラグインを無効にする | `orca plugin disable pippirium.chat-tidy` | `orca plugin enable pippirium.chat-tidy` は `approval_required` で止まります。出力の `--approve` 付きのコマンドで、もう一度承認します。 |
| 削除する | `orca plugin uninstall pippirium.chat-tidy` | 「入れる、入れ直す」の手順で入れ直します。削除でプラグインのファイルと承認は消えます。記録ファイルも消えるかは未確認です。 |

どの方法でも、隠したチャットは戻りません。止めている間は、隠れたチャットに動きがあっても戻しません。必要なチャットは手で開き直します。

### 版

古いメモで題名の印の話を見かけたら、0.1.0 のものです。

| 版 | 隠す判断 |
| --- | --- |
| 0.1.0 | 題名の印。bot が題名の先頭に `[done] ` を付けると `waitMinutes` 後に、`[close] ` を付けると次の見回りで隠しました。印を付けるルールを bot のメモリに入れていました。 |
| 0.2.0 | Orca の記録。いまの条件から、選択中のタブの条件を除いたものです。印は読みません。 |
| 0.3.0 | 0.2.0 に、選択中のタブを隠さない条件を足しました。設定と権限は 0.2.0 と同じです。 |

0.1.0 で隠したチャットの記録は、0.2.0 以降もそのまま引き継ぎます。

## しくみ

### 見回り 1 回の流れ

`sweepSeconds`（既定 120 秒）ごとに、プラグインの worker が次の順で動きます。

1. 読む。`orca bot list` で bot を知り、bot ごとに内部 RPC `bots.chatTree` でチャットの状態を、`orca bot item list` で item を読みます。最後に内部 RPC `session.tabs.listAll` でタブを読み、選択中のチャットを知ります。
2. 決める。チャットごとに、隠す、戻す、記録から外す、そのまま、のどれかを決めます。
3. 実行する。決めた操作を順に実行し、記録を保存します。

読み取りが 1 つでも失敗すると、その見回りでは何も変えません。

### 隠す条件の詳細

サイドバーに行が出ているチャットについて、次の 8 つの条件を上から順に確かめます。すべて満たせば隠します。最初に満たさなかった条件が、隠さない理由になります。右の列は、ログと dry-run スクリプトに出る理由の書き方です。

| # | 条件 | 満たさないときの理由 |
| --- | --- | --- |
| 1 | 選択中のタブではない。 | `selected tab` |
| 2 | Home Chat ではない。Orca の `origin` が `home` 以外です。 | `Home Chat` |
| 3 | Orca がそのチャットを closed と記録していない。 | `Orca lists it as closed` |
| 4 | bot が設定の `excludedBots` に入っていない。 | `bot <名前> is excluded` |
| 5 | エージェントが `idle` である。返信中の `replying`、対応待ちの `needs-you`、Orca が知らない値は、どれも idle とみなしません。 | `agent is replying` など |
| 6 | そのチャットから動かしている worker がない。`bots.chatTree` の `runningTotal` が 0 です。 | `1 worker running` など |
| 7 | 開いた item がない。done と canceled 以外の状態は、知らない状態も含めて、すべて開いているとみなします。 | `2 open items` など |
| 8 | 最後の動きから、下の表の待ち時間が過ぎた。 | `unread, idle 3 h < 24 h` など |

条件 1 から 7 は、時間によらない条件です。条件 1 を先頭に置いているので、選択中のチャットの理由は、Home Chat でも返信中でも `selected tab` と出ます。

| チャットの状態 | 待ち時間 | 隠したときの理由の例 |
| --- | --- | --- |
| 既読で、item が 1 つ以上あり、すべて done か canceled | `waitMinutes` 分 | `finished: read, 2 items all closed, idle 75 min >= 60 min` |
| 未読 | `longWaitHours` 時間 | `finished: unread, idle 30 h >= 24 h` |
| 既読で、item が 1 つもない | `longWaitHours` 時間 | `finished: no items, idle 221 h >= 24 h` |

経過時間は待ち時間の単位で切り捨てて表示します。待ち時間が時間単位のチャットでは、41 分は `idle 0 h` と出ます。判定には切り捨てる前の値を使います。

各条件の元になる値は次のとおりです。

- 選択中のタブ: 内部 RPC `session.tabs.listAll`（引数は `{}`）で、すべてのワークスペースのタブを読みます。タブグループの `activeTabId` が指すタブと、タブ自身の `isActive` が true のタブの、どちらも選択中とみなします。Orca 1.4.284 では、`isActive` はワークスペースのうちフォーカスのあるタブグループの選択中のタブにだけ付くので、`activeTabId` も見ます。チャット以外のタブは見ません。一覧にないチャットは、選択中とみなしません。
- 既読と未読、`origin`、closed、エージェントの状態、worker の数、最後の動き: 内部 RPC `bots.chatTree` の値です。最後の動きは `lastActiveAt` で、`orca bot chats` の `lastActivityAt` と同じ記録です。裏でエージェントが返信すると進み、Chat Tidy が隠す操作と戻す操作では変わりません。
- item: すべての bot の item を、チャットごとに数えます。別の bot の item がこのチャットに紐づいていても、数に入ります。

### 戻す、記録から外す

Chat Tidy は、自分が隠したチャットを記録します。記録にあるチャットは、次のように扱います。

| チャットの状態 | 操作 | ログと dry-run の表示 |
| --- | --- | --- |
| 行が出ていない。隠した後に動きがある | 戻します。記録から外します。 | `reveal ...: active since chat-tidy hid it` |
| 行が出ていない。隠した後に動きがない | 何もしません。 | なし |
| 行が出ている（あなたが開き直した）。隠した後に動きがない | 何もしません。 | `keep ... (reopened after chat-tidy hid it, no activity since)` |
| 行が出ている。隠した後に動きがある | 「隠す条件の詳細」で判断します。満たせば、また隠します。 | `hide ...: finished again: ...` |
| Orca が closed と記録した、または一覧から消えた | 記録から外します。行は戻しません。 | `forget ...` |

- 戻したチャットは記録から外れ、ほかのチャットと同じに扱います。条件をもう一度満たせば、また隠します。
- 隠した後で bot を `excludedBots` に入れても、動きがあれば戻します。
- 開き直したチャットを選択している間は、条件 1 により、また隠すことはしません。
- 戻すときに、画面はそのチャットに切り替わりません。0.1.0 で 1 回確かめました。0.2.0 以降では確かめていません。
- Orca は、隠れたチャットの行を自分では戻しません。返信が届いても、次の見回りまでは隠れたままです。
- 記録にないチャットは戻しません。あなたや別の仕組みが閉じたチャットには触りません。
- `enabled` が OFF のとき、Dry run が ON のとき、停止中のときは、戻す操作もしません。

### 内部 RPC

Chat Tidy は、Orca の内部 RPC を 4 つ呼びます。どれも Orca が公開している API ではないので、Orca の更新で変わったり、なくなったりすることがあります。呼び出しは、Orca の CLI と同じ RuntimeClient を通します。RuntimeClient は `Orca.app/Contents/Resources/app.asar.unpacked/out/cli/runtime/client.js` から読み込みます。

| 内部 RPC | 用途 | 失敗したとき |
| --- | --- | --- |
| `bots.chatTree` | bot ごとに、チャットの状態を読みます。読むだけです。 | その見回りでは何も変えません。 |
| `session.tabs.listAll` | すべてのワークスペースのタブを読みます。見回り 1 回に 1 回、チャットと item を読んだ後に呼びます。読むだけです。 | その見回りでは何も変えません。 |
| `agentSession.close` | チャットの行をサイドバーから消します。 | 停止します。 |
| `agentSession.reveal` | チャットの行をサイドバーに戻します。 | 停止します。 |

Orca に対して使うのは、プラグイン API、`orca bot list` と `orca bot item list`、この 4 つの内部 RPC だけです。

### 壊れたときの動き

次のときは読み取りの失敗として、その見回りでは何も変えません。ステータスバーは `Chat Tidy: read failed` になり、次の見回りで読み直します。通知は出しません。

- `orca bot list`、`orca bot item list`、`bots.chatTree`、`session.tabs.listAll` のどれかが失敗したとき。
- 答えの形が想定と違うとき。たとえば、チャットのタブに `sessionId` や `isActive` がないときです。タブのないワークスペースで `tabGroups` が省かれるのは、想定の内です。
- 読んだ item の数が、Orca が返す件数と合わないとき。読んでいる途中で item が変わると、こうなります。
- RuntimeClient を読み込めないとき。

隠す操作か戻す操作が 1 回でも失敗すると、Chat Tidy は停止します。

- その見回りの残りの操作をやめます。失敗より前に実行した操作は、そのまま残ります。
- 設定のどれかを変えるまで、サイドバーを変えません。見回りは続け、するはずだった操作を `[paused] would ...` としてログに書きます。
- ステータスバーに `Chat Tidy: paused` と出します。
- デスクトップ通知「Chat Tidy stopped hiding chats」を出します。通知は、プラグインの worker が動いている間に 1 回だけです。

通知には、Orca を再起動しても再試行すると書いてあります。ただし、Orca の再起動後に Chat Tidy が自動で動き出すかは未確認です。

### 負荷

Chat Tidy は AI モデルを呼ばず、トークンも使いません。

見回り 1 回の負荷は次のとおりでした。0.3.0 の dry-run スクリプトで、bot が 6 体、チャットが 58 件、ワークスペースが 29 個のときに測りました。

- CLI を 8 回、`bots.chatTree` を 6 回、`session.tabs.listAll` を 1 回呼びます。
- 全体で 0.72 秒から 0.87 秒かかりました（3 回）。
- `session.tabs.listAll` 1 回は、接続を含む最初の呼び出しで 34 ms、2 回目以降は 2 ms 前後でした。答えは約 80 KB でした。

item は 1 ページ 100 件で読みます。item が 100 件増えるごとに、CLI の呼び出しが 1 回増えます。

### ターンのないチャットは改名で戻ることがある

ターンのないチャットとは、エージェントに一度も依頼していないチャットです。この種のチャットは、名前を変えると最後の動きが進みます。ターンがあったチャットは、改名しても進みません。0.1.0 の作業中に、改名の前後で `orca bot chats` の `lastActivityAt` を比べて確かめました。

- ある bot の、ターンがない無題のチャット 4 件は、改名で最後の動きが改名の時刻になりました。
- 同じときに改名した、ターンがあるチャット 2 件は、最後の動きが変わりませんでした。

そのため、Chat Tidy が隠したターンのないチャットを改名すると、改名が動きとして数えられ、次の見回りで戻るはずです。戻る場面そのものは見ていません（未確認）。

## 実機で確かめたこと、まだのこと

### 確かめたこと

作者の Mac の Orca 1.4.284 で確かめました。

| 版 | 確かめたこと | どう確かめたか |
| --- | --- | --- |
| 0.1.0 | 戻すときに、画面がそのチャットに切り替わらない。 | 画面で 1 回見ました。 |
| 0.1.0、0.2.0 | 最後の動きは裏での返信で進み、隠す操作と戻す操作では変わらない。Orca は、返信が届いても行を自分では戻さない。 | 操作の前後で値とサイドバーを読みました。 |
| 0.2.0 | item のないチャットが、`longWaitHours` の後に隠れた。 | ログ `2026-12-03T07:50:44.832Z` の `finished: no items, idle 221 h >= 24 h` |
| 0.2.0 | 隠した後に動きがあったチャットを戻した。 | 同じ時刻のログの `reveal ...: active since chat-tidy hid it` |
| 0.2.0 | 既読で item がすべて閉じたチャットが、`waitMinutes` の後に隠れた。 | ログ `2026-12-03T09:23:35.844Z` の `finished: read, 2 items all closed, idle 61 min >= 60 min` |
| 0.3.0 | 0.2.0 からの更新で、承認を求められなかった。 | `orca plugin update` の結果が `approval: kept` でした（1 回）。 |
| 0.3.0 | 本物のプラグインの worker の中で動く。 | 更新後の `2026-12-03T09:49:13Z` と `09:51:14Z` の見回りが、読み取りに失敗せず終わりました。 |
| 0.3.0 | `bots.chatTree` の行の有無と、`session.tabs.listAll` のチャットのタブが一致する。 | チャット 58 件すべてで一致しました（行あり 9 件、なし 49 件）。 |
| 0.3.0 | 分割したワークスペースで、`isActive` はフォーカスのあるタブグループの選択中のタブにだけ付く。 | ターミナルのタブで観察しました。ファイルとブラウザのタブは Orca のコードで確かめました。 |

検証の記録は、作者の Mac の `~/claude-work/2026-12-03-orca-chat-close/` にあります。リポジトリには入れていません。

### 未確認

- 他の条件をすべて満たす選択中のチャットが、実機で残ること。テストでだけ確かめました。
- 分割したワークスペースで、チャットのタブが 2 つのグループに分かれている場面。テストの偽のデータと、ターミナルのタブでの観察だけです。
- Orca の起動直後など、`session.tabs.listAll` にまだタブがそろっていないときの動き。一覧にないチャットは選択中とみなさないので、選択中のチャットを隠すおそれがあります（推測）。
- Orca のウィンドウが 2 つ以上あるときの、選択中のタブの扱い。
- Orca を再起動した後に、Chat Tidy が自動で動き出すか。
- 見回りがタブを読んでから隠すまでの間に、そのチャットを選んだときの動き。その見回りでは隠れると考えています。タブは読み取りの最後に読むので、間は 1 秒もないはずです。
- Slack、GitHub、Linear、automation から来たチャットでの動き。Home Chat ではないので、条件を満たせば隠します。該当するチャットがまだありません。
- 画面でチャットを開いたときに、既読になるか。
- 画面でチャットを開くことが、動きとして数えられるか。
- 見回りの途中で item が変わったときの動き。テストの偽のデータでだけ確かめました。
- 0.2.0 以降で、戻すときに画面が切り替わらないこと。
- 隠したターンのないチャットが、改名で戻る場面。
- 削除で記録ファイルが消えるか。
- Settings の画面で、Chat Tidy の設定が出る場所。Orca のプラグイン資料とコードでだけ確かめました。
- Orca 1.4.284 より新しい版での、内部 RPC の動き。

## コード

型検査、manifest の検査、テストは次のコマンドで行います。

```sh
npm ci
orca plugin types .
npm run typecheck
orca plugin validate . --json
orca plugin test .
```

- `npm ci` は TypeScript と `@types/node` を入れます。`.npmrc` の `bin-links=false` は消さないでください。`node_modules/.bin` にシンボリックリンクがあると、`orca plugin validate` が `plugin_invalid` になります。
- `orca plugin types .` は、Orca の型定義を `.orca/types` に書きます。`tsconfig.json` はこれを読み込みます。`.orca/` と `node_modules/` は Git の対象外です。
- `orca plugin test .` は `src/*.test.ts` を Node のテストランナーで実行します。Orca のアプリには接続しません。

| ファイル | 役割 |
| --- | --- |
| `orca-plugin.json` | manifest です。権限、ステータスバーの項目、設定と既定値を宣言します。 |
| `src/worker.ts` | 入口です。`sweepSeconds` ごとに見回りを動かし、ステータスバー、ログ、通知、停止を扱います。 |
| `src/sweep.ts` | 見回り 1 回です。読み取り、計画、差分の実行、記録の保存をします。実行は順に行い、最初の失敗で止めます。 |
| `src/plan.ts` | 規則です。チャットごとに、隠す、戻す、記録から外す、そのままにする、のどれかを決めます。入出力はしません。 |
| `src/orca-edges.ts` | プラグイン API の外で Orca とやり取りする唯一のコードです。CLI と 4 つの内部 RPC を呼びます。 |
| `src/orca-install.ts` | 動いているプロセスから、Orca の CLI と RuntimeClient を探します。macOS のアプリの構成だけに対応します。 |
| `src/parse.ts` | CLI、RPC、設定、記録から来た値を型付きの値に変えます。タブの一覧から選択中のチャットを決めるのもここです。設定の既定値 `DEFAULT_SETTINGS` もここにあります。 |
| `src/types.ts` | 共有の型です。 |
| `scripts/dry-run.ts` | dry-run スクリプトです。 |
| `src/plan.test.ts` | 規則の各条件、選択中のタブ、2 つの待ち時間の境界、チャットごとの操作を確かめます。 |
| `src/sweep.test.ts` | 読み取りの失敗で何も変えないこと、隠した時刻を記録すること、Dry run と選択中のタブで何も変えないことを確かめます。 |
| `src/orca-edges.test.ts` | 偽の CLI と RPC で、item のページ送り、件数の照合、選択中のチャットの印、読み取りの失敗を確かめます。タブの一覧を読めないときや形が違うときに、見回りが何も変えないことも確かめます。 |
| `src/parse.test.ts` | `bots.chatTree`、`session.tabs.listAll`、item のページ、0.1.0 の記録の読み取りを確かめます。分割したワークスペースで、選択中のチャットが 2 つになることも確かめます。 |
| `src/settings.test.ts` | manifest の既定値が `DEFAULT_SETTINGS` と一致することを確かめます。 |
| `src/worker.test.ts` | Orca と同じ方法で読み込めること、OFF のときにステータスバーの表示だけを変えることを確かめます。 |

## ライセンス

Apache License 2.0 です。`LICENSE` を見てください。
