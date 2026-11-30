# tools

Run the tests with `node tools/test-tools.mjs [--only <module>]`. Read `tools/CONVENTIONS.md` before you add a tool.

## Delivery driver

- `drive.mjs`: the delivery driver. Each tick it reads GitHub, acts on every open pull request and fills every free worker slot. It runs workers on each row of the `## Driver accounts` table of the vault note `2 Areas/Current setup.md`, any number of rows. Each row has its own runner (`claude`, `codex` or `gemini`), home, worker cap, pace line, stop and active window, and the pace line and each launch record name the row. The first Pullfrog pass of a pull request reads its whole diff, and it is the whole-diff request for more than 30 files or a dependency manifest. Each later head gets the incremental pass, which reads only the commits since the last review. A head that has a review gets no plain request (`review skip (same head)`), and an approval carries to a head with the same own diff (`review skip (same diff)`). A pull request with a fix launch, more than 30 files or a dependency manifest gets one whole-diff pass at an approved head, before the merge. The driver ignores each check run of the Pullfrog app, because the review state already gives the verdict. A merge files one ticket for each class that the `## Class checks` sections of its reviews name.
- Measured number: a pull request that says `Remaining: none` and tracks a ticket with a real `Measure:` line (`measureOf` gives `real: true`) needs a `Measured: <value> on <where>` line in its body. Without it, the driver does not merge and posts one comment with the marker `orbit-drive:measured` that names the line. A pull request that holds the marker comment gets no second one. `Measure: none: <reason>` and a ticket with no section need no line.
- Required checks: `.github/required-checks.json` of a repository holds the required status checks of its `main` as `{ strict, checks: [{ context, app_id }] }`. Each tick applies the file to the branch protection when the two differ. The merge bar of a pull request that changes the file requires the list that `main` has after the merge. Just before that merge, the driver takes each removed check out of the protection, and a failed merge puts it back. After the merge, the driver sends the file of `main`. Each write logs `required-checks` with the old and the new list. A repository with no file keeps its protection, less each check of the Pullfrog app. The driver reads that protection once in each process.
- Merge bar and stale base: before a merge into the default branch, the driver reads the commits of `origin/<default branch>` that the CI of the head did not see. These are the commits from 5 minutes before the first GitHub Actions check start, less the commits that the head holds. When one of them changed a code path that the pull request also changes, the driver does not merge. It updates the branch and waits for the new CI, and it logs `wait: main changed <paths> after the CI of this head started`. A Markdown file never counts. Being behind the base branch alone never updates a branch. A retargeted child also gets an update.
- GitHub read failures: the tick reads the Pullfrog runs once for each repository. A batch of pull requests that fails reads again once at half size. A repository that still fails is unknown for the tick, and the other repositories go on. After HTTP 403 or a rate limit message, the driver reads `gh api rate_limit` and holds its ticks until the reset. After 3 failed ticks in a row, it waits 10 minutes between ticks until one passes.
- `lib/telegram.mjs`: sends each driver notice to the owner's phone with the Telegram Bot API, with the Keychain items `telegram-bot-token` and `telegram-chat-id`. With one of them missing, the driver shows a macOS notification.
- `lib/notice-text.mjs`: rewrites each driver notice in Brazilian Portuguese with one `claude -p` call on `claude-sonnet-5-5`, with no tool and no setting file. When the call fails, the notice goes out with the Portuguese frame of the driver.
- `lib/driver-pin.mjs`: the commit that the driver worktree holds, and the crash count of a new version.
- `lib/stage-budgets.mjs`: the time budgets of the delivery stages and the 30-minute Pullfrog runner budget of each merged pull request over 7 days (`drive.mjs --budgets`).
- `lib/release-train.mjs`: the release train of the driver. Every 4 hours, when a service has unreleased work, it releases API, web, landing and mobile, staging first and then production. It reuses `release-plan.mjs` and `wait-release.mjs`. `drive.mjs --release-now` starts a train at once and `--release-status` prints the newest one.
- `lib/worker.mjs`: starts and watches one headless worker.
- `lib/worker-gh-hook.mjs`: the hook of a code worker. It blocks each `gh` write except `gh pr create` and an edit or a comment on the pull request of the worker's branch.
- `lib/order.mjs`: writes the order that a worker receives from a ticket. When the ticket check refuses a ticket only for a missing `Class:`, `## Permanent fix`, `## Best approach` or `## Every place` line, the order starts with a first step that lists each refusal and writes the missing lines with `update-ticket.mjs body`, then builds.
- `lib/diff-size.mjs`: the one count of the changed lines and files of a change, and the cap of 400 lines and 30 files. `replay-scripts.json` lists the scripts that prove their own output, and a proved file counts 0.
- `lib/github.mjs`: the one GitHub adapter of the driver: reads, the merge bar and every write. It also reads the sections of a ticket body: `classOf` and `permanentFixOf` for a Bug, `bestApproachOf` (`{ precedents, measure, rejected }`), `measureOf` (`{ real, text }`, `{ real: false, reason }` or null) and `everyPlaceOf` (`{ search, hits }`). Each reader returns null for a missing section. `checkTicket` refuses a ticket of any type with no `## Best approach` section, a `Precedent:` line with no `https://` link and no `none:`, no `Measure:` line, or no `## Every place` section with a `Search:` line. `FIRST_STEP_PROBLEMS` lists these refusals and the two Bug refusals.
- `lib/config.mjs`: reads `.claude/orchestrator.json` and builds the environment of a worker.
- `lib/github-auth.mjs`, `lib/github-read.mjs`: GitHub accounts, bounded reads and the read of the required checks file.
- `lib/bounded-process.mjs`: runs a child process with a time limit and an output limit.
- `lib/git-worktrees.mjs`: lists worktrees, removes them safely, and gives a new worktree its dependencies (an APFS clone of the main checkout's `node_modules` when the lock file matches, else one `npm ci`).
- `lib/parity-scope.mjs`: the path rule that decides when a change needs web and mobile parity.
- `lib/attribution-lines.mjs`: finds attribution lines in a message.
- `lib/escape-regex.mjs`: escapes text for a regular expression.
- `red-check.mjs`: runs the Vitest files that a pull request adds or changes on the source of its merge base, in a temporary worktree. It prints one JSON line: `red` when an `expect` assertion fails inside a test that loaded, otherwise `notred` with the fact for the worker. The driver starts it in a detached child when CI is green for a `Bug` ticket that changes `.ts` or `.tsx` app source. It caches the result by head sha in `red/<sha>.json` of its state directory. The merge bar fails `g3-red-missing` until the result is `red`. A crash or timeout retries once. A second one sends the ticket to `needs:owner`. The runner ends every git and Vitest call by one deadline, so it removes its worktree before the driver's limit. `lib/red-check.mjs` holds the pure rules and the Vitest reporter that records the kind of each error, because `expect.poll` copies its stack onto a thrown error.
- `create-ticket.mjs`: creates one ticket, adds it to the board and sets its Status. It refuses a body that `checkTicket` refuses, so a body with no `## Best approach` or no `## Every place` creates nothing.
- `update-ticket.mjs`: writes an owner order or a decision comment on a ticket, with the marker that names the note. Its `body` and `part` modes replace a ticket body or one part comment after `checkTicket` accepts the write.
- `mark-legacy-notes.mjs`: a one-time deploy step that marks the old review and run notes of the open tickets as legacy.

## Product gates

- `check-copy.mjs`, `check-dashes.mjs`, `check-gradients.mjs`, `check-i18n-usage.mjs`: copy, dash, gradient and translation key checks.
- `check-hermetic-web-build.mjs`, `check-native-module-copies.mjs`, `check-android-bundle.mjs`: build and bundle checks.

## Release and devices

- `release-plan.mjs`: plans a production or staging release.
- `wait-release.mjs`: waits for one release run and checks the deployed commit.
- `testflight-access.mjs`, `lib/app-store-connect.mjs`: App Store Connect access for TestFlight.
- `android-boot.mjs`, `android-emulator.mjs`, `ios-simulator.mjs`: start and drive the local devices.
- `generate-brand-assets.mjs`: builds the brand images.
- `select-artifact-attempts.mjs`: picks the artifact of a build attempt.
- `orca-web-port.mjs`: derives the web port of a worktree.
- `desktop-bench/`: the desktop acceptance run.
- `arch-map.mjs`: writes the architecture map on demand.
