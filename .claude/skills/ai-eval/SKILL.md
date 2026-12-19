---
name: ai-eval
description: Run the on-demand Orbit AI prompt-to-behavior eval (the live core set gate, and the launch corpus) and read its pass^k report. Use for Orbit AI capability checks, not UI tests or API fixes.
---

# Orbit AI eval

Read the capability eval section of [TESTING.md](../../../TESTING.md) for fixture requirements, environment keys and the exact commands.

For an offline check, run `npm ci --prefix evals/astra --workspaces=false`, then `npm test --prefix evals/astra`. It uses local providers and recorded staging streams. It starts no server and spends no model credit.

## The gate for the Orbit AI: the core set

The gate is one live core-set run on staging at the `main` commit that holds every AI ticket of #2129, before the flag `ai_change_plan` turns on for every account. It is not one run for each AI pull request. A pull request that changes the AI in flag-off form, or fixes the current path, merges on its offline evals and unit tests. It names no live run as a merge condition. Run the gate from a local checkout, against the staging build of that `main` commit. Add no schedule and no automatic trigger. Regenerate `evals/astra/catalog.yaml` from a clean API checkout at the evaluated commit first. The run refuses another commit.

The release train also holds the API production release of a commit that changes the AI until its merged report passes. The merge records the verdict for the train, so run the merge on the machine of the driver. The `release` skill has the rule.

The core set is `evals/astra/core/situations.yaml`. It holds 21 situations, each in 3 frozen phrasings, each in English and pt-BR. Each case sends `POST /api/chat/stream` as a shipped client does. The grader reads the outcome: the held previews, the questions before the preview, and the saved state after approval. It grades no tool name. `llm-rubric` grades only the text of a read answer.

The human-phrasing set, `evals/astra/core/human-phrasings.yaml`, holds the words that people type. It runs in the must-pass run, and each of its cases is must-pass. A production turn that ends with no change list and no question becomes a case of this set within 24 hours. A new case changes `corpusDigest`, so the baseline of `main` runs again.

The gate is two runs from `evals/astra`, then one merge:

- `npx promptfoo eval --config core/must-pass.promptfooconfig.yaml` runs the must-pass cases at k=3. A case passes only when all 3 attempts pass (pass^3).
- `npx promptfoo eval --config core/other.promptfooconfig.yaml` runs the other cases at k=1.
- `node core/merge.mjs --run-cost-usd <measured cost> --baseline <baseline summary.json> <run summaries>` writes the core report with the verdict.

The gate passes when all of these hold:

- Every must-pass case passes.
- The pass^k rate of the core set is at or above the baseline.
- No attempt asks more often than its case allows.
- One model call costs at most the limit of the newest accepted model ADR.

The baseline is the merged report of `main`. Run `main` with `--as-baseline` in place of `--baseline`.

Set `ORBIT_EVAL_MUST_PASS_K=1` on both runs only for a change whose model input equals the model input of `main`. Say why in the pull request body. A k=1 gate compares only with a k=1 baseline of `main`. The merge refuses a mix of k values.

`ORBIT_EVAL_ASTRA_PATH` names the path that a run measures: `block-first`, the default, for the API without the `ai_change_plan` flag, or `change-plan` for the API with that flag on. Set it on both core set runs and on the launch corpus run. The run reads `/api/config` for each eval account before its first turn. The run stops when `features.ai_change_plan.enabled` does not agree with the path. `catalog.yaml` holds the `block-first` lists under their own keys and the `change-plan` lists under `changePlan`. Each window and each merged report state their path, and a summary with no path measured `block-first`. The merge refuses windows of two paths in one verdict. A `change-plan` run compares with the `block-first` baseline of `main`.

On the `change-plan` path the model sends each account change in one typed change list. The list is one tool for each change kind, and `changePlan` holds its lists. The trace names each change by its kind. `TESTING.md` `### Change list declarations` has the detail.

No rerun on the same build replaces a failure. A failed attempt of the build fails its case. A throttle, a spend ceiling, a failed precondition or a missing trace is no evidence. It leaves the case incomplete, and only that case continues in a later window. After a fix, give the failed cases one more live run on the fixed build, and pass its summaries to the merge with `--rerun`. A reply that the grader cannot read is a grader limit. It has no verdict and clears only through `--rerun` on a later API commit.

A fix round never calls the provider. Replay recorded provider responses offline, or use a fake completion client.

The server owns the model and the effort, from the newest accepted model ADR. Send no model override. A change of model or effort is the owner's decision and becomes an ADR first.

## Spend rules

Eval traffic uses `AI__EvalApiKey`, the separate key of the `Orbit Eval` project with a hard monthly limit. An eval account without that key fails closed. The API enforces `AI__EvalDailyBudgetUsd`, a shared ceiling for each UTC day and environment: 1.20 USD on staging and 0.50 USD on production. It counts every eval account, also an `astra_eval_unmetered` account.

- When a ceiling stop would keep a run that the owner needs today from ending today, raise `AI__EvalDailyBudgetUsd` on the staging service to the value that the rest of the run needs. Write the old and the new value in the ticket, then continue.
- Any other ceiling stop ends the window of that UTC day. The run continues with its incomplete cases in the next window.
- Never continue on another account, key or environment. Never reset a counter or rotate accounts.
- The launch corpus gate runs once, with a 2 USD ceiling for that run. The ceiling returns to the daily value of its environment after it.

Write the cost estimate on the ticket before any paid-key run: cases x attempts x calls x price, from the newest measured figures. Record the actual cost there afterward. Read it from the daily `AI cost` line of the API for the eval purpose, and pass it to the merge as `--run-cost-usd`.

Use the configured disposable eval accounts and their fixture reset executable. Never use a personal account. Enable the `astra_eval_trace` account flag through `/flag` only for disposable fixtures, record its previous state, and restore it after the run. For a `change-plan` run, turn on `ai_change_plan` for the eval accounts in the same way. Confirm that the environment and credentials exist without you showing their values.

## Reports

Read the report that the merge writes: the core report for the core set, the combined report for the launch corpus. Report the outcome of each case. Separate a failed behavior from incomplete evidence. Missing, mismatched or skipped evidence cannot approve a gate. A held `PendingConfirmation` preview proves only a proposal. The saved state readback proves the write.

Keep the sanitized summaries and the attempts directory of each window before another run overwrites them. Attach no raw promptfoo database, response or trace to a pull request. Record behavior failures on the work ticket. This skill does not authorize a behavior change, a ticket write or an outbound message.

## The launch corpus

`evals/astra/scenarios.yaml` and `evals/astra/composition-scenarios.yaml` are the full corpus. Each case states its expected `outcome`, runs on the client path and gets the outcome grade of the core set. No case grades a tool name. A case names the old code path of each request family that it covers in `metadata.legacyPaths` (`evals/astra/families.mjs`). Run it with `npx promptfoo eval`, one attempt for each case. The structure check reads the lists of its path in `catalog.yaml`. The read before `ask` and the `selection_required` clause apply to the `block-first` path only. On the `change-plan` path the API needs no read before `ask`, and its `ask` takes `about` and `several`. This local run is the only live run of the corpus. Merge the window summaries in time order with `node merge-reports.mjs` from `evals/astra`. Follow the `Daily windows and combined report` section of TESTING.md for the commands. For an offline assertion audit, run `node evals/astra/replay.mjs <source-window> <separate-output>`. The audit replays each call against the lists of the path that the window summary states.
