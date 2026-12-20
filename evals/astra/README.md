# The evaluation of the Orbit AI

## Astra capability eval

`evals/astra` is a standalone npm package outside the app workspaces and `dotnet test`.
It pins promptfoo, uses its maintained HTTP provider, and sends multipart `message`, `clientContext` and
`history` fields to `POST /api/chat`. The server selects Astra's model. The superseded model
comparison is absent; this harness cannot override that selection. D147 selects `gpt-6-luna`
at low effort.

### Live gate and spend rules

The core set (`### Core set gate`) gets one live run, from a local checkout, on staging, at the `main` commit
that holds every AI ticket of #2129, before the flag `ai_change_plan` turns on for every account. A pull
request that changes the assistant in flag-off form, or fixes the current path, merges on its offline evals and
unit tests and names no live run as a merge condition. The app-launch live gate runs the launch
corpus once, with one attempt per case and a 2 USD spend ceiling for that run; the ceiling returns to
the daily value of its environment after it. After a fix, the failed cases and the cases with a grader limit run once more
live on the fixed build. A rerun on the same build never replaces a failed case. When staging serves
another API commit before the run ends, the cases without a verdict continue on that build. There is no
other live run. A fix round never calls the provider: it replays recorded real provider
responses offline at the model-service port, following the `orbit-api`
`tests/Orbit.Application.Tests/Fixtures/` pattern, or uses a fake completion client.

Eval traffic uses `AI__EvalApiKey`, the separate OpenAI key for the `Orbit Eval` project
with a hard monthly limit. An eval account without that key fails closed and never falls
back to the production key. The API enforces `AI__EvalDailyBudgetUsd`, a hard shared ceiling
per UTC day per environment for all eval accounts together: 1.20 USD on staging and 0.50 USD on
production (`infra/configuration.tf` in `orbit-api`). The per-account
`astra_eval_unmetered` flag does not bypass this shared ceiling.
A ceiling stop ends that UTC day's window; the gate continues with its remaining cases in the
next UTC day's window (`### Daily windows and combined report`). Never continue it on another
account, key or environment, reset a counter, raise a ceiling or rotate accounts to finish. No paid-key probe
runs without a written cost estimate on the owning ticket first; record the actual cost
on that ticket afterward.

Before a live run, regenerate the tool catalogs from a clean checkout of the evaluated API
commit with `node evals/astra/generate-catalog.mjs <api-checkout>` from the repository root.
The exporter uses the API's tool registrations, request builder and strict schema normalizer for both
composition and legacy clients, in two flag states. With `AiBlockFirst` alone, it writes the `block-first`
lists under their own keys: `tools`, `legacyTools`, `offerTools`, and the post-read and habit-setup lists.
With `AiBlockFirst` and `AiChangePlan`, it writes the `change-plan` lists under the `changePlan` key:
`tools`, `legacyTools` and `offerTools` (`### Change list declarations`). On that flag the API keeps one `ask` declaration for the whole
turn, so `changePlan` has no post-read list and no habit-setup list.
`catalog.yaml` records the full source SHA as `apiCommit`. Generation refuses a dirty API tree.
The parts export advertises `CHAT_BLOCK_KINDS` from the shared client registry; the legacy export
omits part kinds. The catalog regression requires `ask` for the parts client and excludes it for legacy.
The exporter supplies chat context values by constructor parameter name and refuses unknown parameters,
listing their names before invoking the constructor. Each API service that the exporter stubs is a class that
implements its whole interface, so a new interface member stops the build until the exporter answers or refuses it,
and a refused member that the export reaches fails with its own name.
`node evals/astra/generate-catalog.mjs --check [<api-repository>]` fetches the commit that `catalog.yaml` names
(from the public `orbit-api` repository by default), builds and runs the exporter against it, and fails when the
exporter does not build or run, or when its output differs from `catalog.yaml`. So it proves this repository's
exporter, generator, `CHAT_BLOCK_KINDS` and `catalog.yaml` against that commit. The commit does not move, so
`orbit-api` drift after it reaches the eval only through the API that the eval target serves. With
`ORBIT_EVAL_BASE_URL` set, the check first reads the target's `/health` and refuses a served commit other than
`apiCommit`, with the message of the live run's own check. Regenerate at the served commit; exporter drift then
stops the build with CS0535 or a refusal that names the member. The offline suite runs the check without
`ORBIT_EVAL_BASE_URL`; set `ORBIT_API_REPOSITORY` to a local `orbit-api` repository to fetch the commit without the
network. The exporter tests require the .NET SDK.
Structural validation selects the lists of the run path (`### Run path`), then the schema matching the
case's `clientContext.supportsParts`. It removes
only properties the API's trace sensitivity collector marks for omission, retaining all observable constraints.
The live gate checks `/health` before its first case and before refreshing credentials. It refuses to
start unless the reported `commit` matches `apiCommit`, naming both commits and the regeneration command.
The other offline unit tests validate against the committed catalog without contacting the API.

### Run path

`ORBIT_EVAL_ASTRA_PATH` names the path that a run measures. Set it on the launch corpus run and on both
core set runs.

| Value | Path | `ai_change_plan` of each eval account |
|---|---|---|
| `block-first` (the default) | The API without the flag | off |
| `change-plan` | The API with the flag | on |

An unknown value stops the run before its first request. Before its first turn, the run reads `/api/config`
for each eval account. It stops when `features.ai_change_plan.enabled` does not agree with the path. The
message names the credential key and the `/flag` action. For a `change-plan` run, turn the flag on for the
eval accounts through `/flag`, record the state before, and put it back after the run.

The path selects the lists of `catalog.yaml` for four readers: the structural assertion, the private
evidence of an attempt, the offline audit and the offer check of a launch run. The write class and the
sensitive fields of a tool are the same on both paths. The lists of the `change-plan` path declare its
change list (`### Change list declarations`).

Each window summary and each merged report state the path: `path` in `summary.json` and `Path:` in
`summary.md`. A summary with no path measured the `block-first` path. Each merge refuses windows of two
paths in one verdict. The path is not a part of a core set case, so both paths have the same `corpusDigest`.
A `change-plan` run compares with the `block-first` baseline of `main`, and the merged report names the
path of its baseline.

### Change list declarations

On the `change-plan` path the model sends each account change in one typed change list. The API declares
one tool for each change kind. Each tool adds the `plan_title` argument.

A change kind is a registered write tool that is not a merged single form. The lists declare each read
tool, `ask` and `revise_pending_changes`. They declare no `present_plan` and none of the five merged
single forms: `create_habit`, `create_sub_habit`, `delete_habit`, `log_habit` and `skip_habit`.

The exporter accepts `present_plan`, which has no registry entry, by the producer constant
`PlanToolDeclaration.Name`. It refuses each other declaration with no registry entry.
`changePlan` also holds the facts that a trace reader needs: `changeKinds` (the name, the write class and
the sensitive fields of each kind, from the tool registry) and the producer name `planTitleArgument`.

The eval trace holds one call for each change: the name is the change kind, the id is the id of the
change, and the arguments are the arguments of the change. These are not the arguments of the model
call. So each reader of a trace (`### Run path`) reads a traced change against the declaration of its
kind without `plan_title` (`trace-policy.mjs` `catalogsOf`).

Fixture requests retry one transport timeout or network failure for `GET`, `DELETE`, and verified
replacement `PUT` routes: `habits/{id}`, `habits/{id}/checklist`, `tags/{id}/assign`,
`calendar/selected-calendars`, and `calendar/auto-sync`. Profile timezone and language setters
increment a reminder version and remain unretried, as do other `PUT` routes, `POST`, and `PATCH`.
Each attempt retains its 15 second deadline; the three rate-limit waits have a separate budget.

For the app-launch gate, use `/flag` to turn on the plain `astra_eval_unmetered`
flag for `ORBIT_EVAL_TOKEN`, the main account, keeping global enablement off. Keep it off for
`ORBIT_EVAL_FREE_TOKEN` (`free-at-limit`) and `ORBIT_EVAL_BUDGET_TOKEN` (`budget-exhausted`)
so those accounts still prove the limits refuse. The flag resolves in staging and for production
eval accounts admitted by the API's `StagingEval:AccountIds` allowlist.
The startup hook waits for `/health`, refreshes each selected account and reads its authenticated
`/api/config`; `features.astra_eval_unmetered.enabled` must be `true` for the main account
and `false` for both refusal accounts before any case starts. A missing flag or policy mismatch
stops the run with the account selector and the `/flag` action to turn it on or off. The hook then
checks `features.ai_change_plan.enabled` of the account against the run path (`### Run path`).
The hook passes the resolved value to every fixture attempt without rereading config.
After those checks and before the first case, it warms each selected credential account once
through the same fixture reset used by that account's first selected case. The existing health
wait runs first. Warm-ups use cloned cases, so their evidence never substitutes for an attempt's
own reset. A failed warm-up emits one credential-safe warning per account and continues; each
case still refreshes and resets normally, and only its own evidence can satisfy its precondition.
Restore the previous account targeting after the run.
Do not raise or restore quotas through `staging-ai-limits.sh` for an eval window.

From the repository root, install the shared workspace dependencies and the standalone eval package:

```sh
npm ci --workspace packages/shared --ignore-scripts
npm ci --prefix evals/astra --workspaces=false
```

The harness imports shared TypeScript source, whose dependencies resolve from the root install.
The shared workspace install skips lifecycle scripts and does not install the app workspaces.
From `evals/astra`, run `npx promptfoo eval` after preparing the environment below.
Run the clean-install regression check with
`npm test --prefix evals/astra -- __tests__/install.test.mjs`. The check
copies tracked harness and workspace inputs to a temporary directory, runs these documented installs,
imports every runtime harness module and executes the real promptfoo CLI with offline providers
through all hooks.
The check requires npm registry access or a populated npm cache; it uses no Orbit or grader credentials.
The live eval runs only on demand from a local checkout; no schedule, push or pull request starts it.
This local run is the only live run.
Runs record real message usage and incur endpoint and rubric-grader charges. The main account's
flag exempts its per-account daily message, model-call and spend ceilings; the refusal accounts
remain metered. All eval accounts remain subject to the shared eval ceiling.
Use disposable eval accounts. Write scenarios require held previews; correction scenarios create
a verified setup turn first. Most cases leave previews held. Starting-step save and brain dump
cases approve their verified previews through the existing confirmation gateway. Restart cases
also exercise approval and rejection. All require independent persisted readback.

The standalone eval package declares the ICU translator and its React peer at the versions locked
for the clients; the shared-only install does not install peer dependencies.
The HTTP provider applies the case locale after response extraction, because the installed HTTP
response transform receives only HTTP metadata. The graded answer uses the shared message selectors,
action chip resolver, account row formatters and locale catalogs. Ordered blocks project their
initially displayed fields; hidden audit summaries, payloads, collapsed content and untranslated
transport labels never enter the rubric. Raw
composition and tool evidence remain available to the structural assertions.

Each attempt writes `reports/attempts/<caseId>-r<repeat>.json`, including successful attempts.
These mode-600 records in the private mode-700 reports directory contain the graded visible answer,
composition block kinds and subtypes, tool names, observable arguments and outcome statuses,
optional eval trace timing phases, every assertion verdict and reason, and the final-answer grader rationale.
Renderer failures retain the exception message and failing block kind in the evidence and attempt reason;
their answer is null because no projection reached the grader. Failed cases in `reports/summary.md`
link to every attempt's evidence. The compact `reports/results.json` remains the verdict index.
Evidence omits raw HTTP headers, tool result payloads and request or call identities. Arguments reuse
the graded trace catalog's API sensitivity marks and retain only declared schema fields. Credential
values, email addresses and UUIDs are redacted from persisted text, including reasons and grader rationale;
otherwise the visible answer is preserved exactly, including whitespace. Unknown tools retain their
name and status with null arguments. Reports remain local private artifacts and must not be committed.

Suggestion cases negotiate the API's `habitSuggestions` kind explicitly. The eval projects the
producer's draft fields directly, including the localized date, checklist, schedule and reason;
this covers the API capability independently of the shared client block schema. The composition
gate requires complete distinct drafts and accepts only the producer's short introduction before
the block. Duplicate cases reuse the localized `pro` fixture and require its registered habit ID
as `existingHabitId`, rejecting a second draft for the same habit.

Starting-step cases negotiate the API's `oneSmallStep` contract explicitly, independently of the
shipped client schema.
Each locale covers an initial stuck prompt, a smaller action, task approval, checklist approval and
a client whose `partKinds` omits `oneSmallStep`. The legacy answer must equal the tool's step text
without action prompts. The typed answer has one block, the three server labels and no framing prose.
Follow-ups send the returned action's complete `message` with verified setup history and the setup response's
`conversationId`; the legacy client predates that id and sends none. The smaller
rubric receives the original activity and step to compare effort semantically, allowing equivalent
activity wording. A save case names the returned step in its change list (`previousStep: true` for a task title,
`appendsPreviousStep: true` for a checklist).

A save case holds `decision: approve`. The outcome grade checks the composition and the held change list, then
approves the preview through the confirmation gateway and reads the saved state back (`core/outcome.mjs`). A task
save is one `create` with a one-time frequency, no frequency quantity and the rows `days`, `is_bad_habit`,
`is_general` and `parent_habit_id` as exact preview text when the preview shows them. The readback reads the title and
the schedule fields only, so the preview grades those four rows. A checklist save is one `update` of the stored habit:
every existing item and checked state stays in order, and the new step is appended once as unchecked.
Confirmation tokens and execution response bodies are never evidence. These offline tests do not replace the app-launch gate on the matching API commit.

Brain dump cases cover mixed tasks and habits, existing activity reuse and requested ideas in
en and pt-BR. Each attempt uses the isolated fixture reset and snapshots stored habits before chat. Each case holds
`composition: { mode: preview, previewNote: plain, previewOnly: true }` and `decision: approve`. `previewOnly` allows
the preview and its note and nothing else: no block, follow-up, action, policy denial or failed operation.
`previewNote: plain` holds the note beside the preview to one sentence without a figure, on one line of 180 characters
at most. The change list holds one `create` for each item of the request, and each create states
`parent_habit_id: No parent`, so a create that the preview files under a stored habit fails. A reuse case states a
`reuse` change for the stored habit, so a preview that leaves it out fails. A mixed or an ideas case states
`reuses: true`, so a stored habit that the preview reuses and the request does not name is a change outside the
request. An ideas case states one more `create` with `frequency_unit: Day`: the idea joins the same preview. It also
states `distinctTitles: true`, so two creates with one title fail. The grade does not compare that idea with the
suggestion draft. The outcome grade then approves the preview through the existing confirmation gateway and reads the
saved items back: title, schedule and time. Each fixture habit must keep its id, title, frequency, its log of the day and each log before the account date, and appear only once. The grade does not read the due time of a fixture habit (the snapshot row holds none) or the count of pending operations.
Offline tests do not replace the live gate.

Refine cases first run a real suggestion setup turn on the client path. The setup states `outcome: { read: true }` and its
own `composition`, and `prepareHeldPreview` in `setup.mjs` grades it with the outcome grade and then with `composition`. No
tool gate runs on the setup turn. The case then sends one of those drafts, the instruction and language as JSON to
`POST /api/chat/habit-suggestions/refine`. This endpoint returns one draft rather than a chat
response or eval trace. Its assertions validate that draft's shape, original identity and requested
schedule, treating selected weekdays as a set while rejecting duplicates. Schedule-only cases also
require the selected title, habit type and checklist to stay unchanged. The semantic grader receives
the original selected draft and instruction to check meaning beyond those deterministic constraints.
Replacing the selected draft must preserve every sibling and its order. The assertions do not invent
tool evidence for the refine request. Each refine case records two messages at `k=1`, including
setup, even with the main account's exemption. Harness tests exercise
this flow offline; never treat their passing result as evidence from a live model run.

### Core set gate

The core set is the gate for the assistant: one live run on staging at the `main` commit that holds every AI
ticket of #2129, before the flag `ai_change_plan` turns on for every account. It is not a gate for each pull
request. `evals/astra/core/situations.yaml`
holds 21 situations, each in 3 frozen phrasings, each in English and pt-BR (126 cases): every owner turn
on record, one situation for each defect class, and the same-title family. A case never changes. The
`corpusDigest` of each report names the cases it measured: each phrasing, each recorded message, each
expected outcome, each answer and the image. The merge refuses two digests. The core set does not load
when a situation expects a change whose saved state the readback cannot read (`core/corpus.mjs`), so no
live turn spends on it.

Each case runs as a person with a shipped client (`core/client-turn.mjs`, `core/conversation.mjs`):

- The request is `POST /api/chat/stream` with an `Idempotency-Key`, built by the shared
  `buildChatClientContext` (with a `conversationId` and the clock setting of the account profile) and
  `buildRecentChatHistory`, and read through the shared `sendChatStreamTurn` loop and stream parser.
- A reply without a preview is a question only when it shows a choice or question card, or a list card
  whose action can hold the request. `orbit-api` ends a reply with a question only through a valid,
  accepted `ask`, which is always one of these cards; a question in text comes from an invalid ask or
  from the server fallback after the model did not ask. So a text-only reply fails the case, whatever it
  says, and so does a list card of another action. The person does not answer them. One question past
  the allowed count is recorded and not answered.
- The person answers a card through `blockAnswer` when the card can hold the decision of the case, and
  types the decision when no card can. The record of a list row, and of a card option that is not a
  record id, comes only from the `ask` arguments in the eval trace. So the run stops before its first
  turn when `/api/config` shows the `astra_eval_trace` flag off. A card turn without the trace that its
  answer needs gives no evidence. A trace whose `ask` call does not map each row to one record is a
  grader limit.
- A later owner turn starts from the recorded messages that came before it. The class e turn
  `owner-water-typed-answer` runs live instead: the earlier owner messages go first, in one conversation,
  so the server holds the state that it held for the owner.

The outcome grader (`core/outcome.mjs`) reads no tool name:

- It turns the held previews into a change list (`core/change-list.mjs`): the kind of each change, its
  record and its changed fields. It compares that list with the expected list of the situation. A field
  that the preview marks `suggested` with a removal is an offer of the assistant. A field marked `stored`
  is a change that the server derives, unless a held write in the eval trace names it: a clear
  (`clear_fields`, `clear_parent` or an empty array), or any edit in the `edits_json` of a held revision.
  The list keeps offers and derived changes apart from the requested changes. A field that the request
  did not name and that is neither an offer nor derived fails the case. A preview turn without the trace
  that shows a `stored` field gives no evidence.
- It counts the questions that came before the preview, against the minimum and the maximum of the case.
- When the preview matches, the eval approves it as the client does and reads the saved state back
  from `eval/snapshot`. It reads each field that the request names: the title, the due date and the
  frequency from the snapshot row, and the due time of a created record from `GET habits/{id}`.
  The person approves the preview as shown: an updated record holds each value that its rows show, and
  each offered sub-habit draft is saved as one new record with its title. A preview that does not match
  is never approved.
- A read request fails when its reply holds a preview, or a choice, question or list card. Only a card
  is a question, as for a write request.
- `llm-rubric` grades only the text of a read answer.

Run the gate with `factory/evaluate.mjs`. It starts an API on this computer, writes the catalog of its commit, makes the
eval accounts with their flags, and runs both configs. Then merge from `evals/astra`:

```sh
ORBIT_UI=<ui checkout> ORBIT_API=<clean api checkout> node factory/evaluate.mjs change-plan
node core/merge.mjs --run-cost-usd <measured cost> --baseline <baseline summary.json> \
  reports/core-must-pass/summary.json reports/core-other/summary.json
```

The must-pass run repeats each of its 90 cases 3 times; a case passes only when all 3 attempts pass
(pass^3, `core/corpus.mjs`). The other run holds 36 cases at one attempt. Each test carries its k as its own
promptfoo `options.repeat`, so no config holds a global repeat.
The must-pass run also holds each case of `core/human-phrasings.yaml`, at the k of a must-pass case.

k=3 is the default. Set `ORBIT_EVAL_MUST_PASS_K=1` on both runs to run the must-pass cases at
k=1 only for a change whose model input equals the model input of `main`: for each turn, the API sends the model
the same model and effort, instructions, tool declarations and messages as `main` does (rows 3a, 3b and 4 of the
build queue of #2129). The pull request body of that change says why its model input is equal. Each window and
the merged report state their k. The merge refuses a k=1 window, rerun or baseline in a k=3 verdict, and a k=3 one
in a k=1 verdict, so a k=1 gate compares with a baseline of `main` that also ran with `ORBIT_EVAL_MUST_PASS_K=1`.

Set `ORBIT_EVAL_ASTRA_PATH` on both runs to name the path of the gate run (`### Run path`). Each window and
the merged report state their path, and the merge refuses windows of two paths in one verdict.

Each run writes
`reports/core-<run>/summary.md`, `summary.json` and private `attempts/` evidence. Select cases for a daily
window with `--filter-metadata 'id=<ids>'`; a situation ID selects its six cases. Preserve each window's
directory before the next run overwrites it, and give every window summary to the merge. The merged report
links each attempt of a failed case to the `attempts/` file of the window that measured it, relative to
`reports/core`, so keep each window directory where the merge read it. The `sourceWindow` of each case, and
each refusal that names an input (`Input N`), give the one-based position of its path among the window summary
paths of the command line. Neither `--rerun` itself nor the `--baseline` report counts.

`core/merge.mjs` writes `reports/core/summary.md` and `summary.json`: k and pass^k for each case, pass^k
for each family and locale, the questions before a preview against the allowed count, the measured model
calls, the seconds that the person waits and the cost of each case, the number of UTC-day windows, and the
gate verdict. The gate passes when:

- every must-pass case passes;
- the pass^k rate of the core set is at or above the rate of the `--baseline` report;
- no attempt asks more often than its case allows (an attempt stops one question past the allowed count, before
  any preview, and keeps that count);
- one model call costs at most 0.0009 USD, the D147 limit of the `orbit-api` `AiInputBudgetTests`.

The merge also records its verdict in `eval-gate.json` of the driver state directory, under the API commit of
the last build that it measured. The release train releases an API commit that changes the AI to production
only with a `pass` there (`tools/lib/release-train.mjs`).

The baseline is the merged report of `main` in which every case has a verdict. The merge refuses a window
summary, a report of another corpus and a report with an incomplete case. The baseline run of `main`
passes `--as-baseline` in place of `--baseline`. A merge without one of the two is refused.

The API returns no cost for one turn. Read the run's cost from the API's daily `AI cost` line for the
eval purpose and pass it as `--run-cost-usd`; each case takes the share that its measured model calls
hold (one `model_call` phase of the opt-in trace is one model call), with the calls of the attempts that
a later window or a rerun replaced. Without it the gate stays incomplete. A turn that fails, a card turn
that returns no trace, and a preview turn without the trace that shows a `stored` field add no counted
model calls, so the cost of one model call reads a little high.

No rerun on the same build replaces a failure. An attempt that fails, fails its case for that build:
a wrong preview, a reply without a preview and without a question card, HTTP 5xx, a stream that ends
without a final event, or a failed approval. Only a throttle (HTTP 429), a spend ceiling
(`AI_DAILY_BUDGET_EXCEEDED` or `AI_PROVIDER_QUOTA_EXHAUSTED`), a failed precondition, a failed rubric
grader, a failed card question read, a card turn without the trace that its answer needs and a preview turn without the trace that
shows a `stored` field are no evidence. Such an attempt leaves its case incomplete, and only such a
case may appear again in a later window of the same build. The merge refuses a second result on one
build for a case that passed, failed or holds a grader limit, an ordinary window of another API commit,
and a case whose `k` differs from the corpus.

A reply that the grader cannot read is a grader limit. The case has no verdict, nothing is approved, and
the report lists grader limits apart from behavior failures. The merge refuses a later window of the same
build for the case, as for a verdict. Each kind clears only through `--rerun` on a later API commit of the
pull request; until then the gate of that build stays incomplete. Extend the grader before that rerun.

- A preview limit (`The grader cannot classify a held preview`): the private evidence of the attempt
  (`attempts/<case>-r<n>.json`, `heldPreviews`) keeps its held previews, with each record id replaced by
  the name that the case gives the record, and the fields that the held writes name (`written`). The
  extended grader regrades them offline with `gradePreview({ questionsBeforePreview, previews, written })`;
  record that verdict on the work ticket, because the merge does not take it.
- A card limit (a same-title or list card that the grader cannot answer): the attempt ended at the card,
  before any preview, so the evidence keeps no preview. Only the rerun measures it.

After a fix, run the failed cases and the cases with a grader limit once more on the fixed build, and
give those summaries to the merge with `--rerun`:

```sh
node core/merge.mjs --run-cost-usd <measured cost of all builds> --baseline <baseline summary.json> \
  <first-run summaries> --rerun <later-build must-pass summary> --rerun <later-build other summary>
```

The rerun takes the place of the first result. A case has one rerun: the merge refuses a second one.
`--rerun` declares which windows belong to a later build, so the merge refuses a later build given
first without the flag.

Staging can serve another API commit before each case has a verdict: after a fix, or after a release
of another commit. An ordinary window on the new commit is refused, because the ordinary windows measure
the first build. Run the cases without a verdict on the new build, and give those summaries to the merge
with `--rerun` also. A case is without a verdict when no window held it, or when its attempts gave no
evidence. These rules apply to each later build:

- A case without a verdict runs on the later build and uses no rerun. A pass or a fail there is its first
  verdict, so a failure there keeps the one rerun of the case for the next fixed build. A case that
  stays incomplete there (no evidence again, or a grader limit) has no verdict on that build.
- A case that failed or holds a grader limit on an earlier build uses its one rerun.
- A case that passed keeps its build. The merge refuses a later result for it.
- The entry of the later build takes the place of the earlier entry, whole. The attempts of one case
  come from one build, so the attempts of two builds never make one verdict.
- A later build continues across UTC-day windows as the first build does.

Give the `--rerun` windows of one build together, in the order of the builds. The merge refuses a
`--rerun` window on the first build and a return to an earlier build. The report names the API commit of
each later build, with three counts: the reruns, the first verdicts, and the cases with no verdict and
no rerun. Each count holds only the cases whose final entry comes from that build: a case that a later
build measures again counts only on the last build that measured it. The pass^k column of each case that a later build measured holds one of these marks:

- `rerun on <commit>`: the case used its one rerun on that build. The mark stays with each result of the
  rerun, `incomplete` included.
- `first verdict on <commit>`: the case got a pass or a fail on that build, and used no rerun.
- `no verdict on <commit>`: the case stays incomplete on that build, and used no rerun.

The merged `summary.json` holds `laterApiCommits`, and each measured case holds the `apiCommit` of its
build. Each other case keeps its verdict of the first build.

Offline checks (`npm test --prefix evals/astra -- __tests__/core-outcome.test.mjs __tests__/core-corpus.test.mjs
__tests__/core-report.test.mjs __tests__/core-cli.test.mjs`) replay recorded staging streams of the
owner's Water request through the real driver, grader and promptfoo CLI. One stream is the recorded
reply that held only a list card for a log; the grader must fail it. They never prove live behavior.

### Proactive offer gate

The `offers-*` families add 70 bilingual cases to the composition corpus, bringing it to 184 cases
and the full launch corpus to 205. The same-title families then add 30 cases to `scenarios.yaml`,
bringing it to 51 cases and the full launch corpus to 235. Each case runs the configured `k` attempts and retains its
family/locale pass^k result.
The app-launch gate uses `k=1`. Fixture selection is explicit in `vars.offerState` and stays the
same on retries. Each state has its own case identity in both locales:

| Offer family | States |
|---|---|
| `goal-behind` | `at_risk`, `behind` |
| `goal-on-track` | `on_track`, `completed`, `no_deadline` |
| `reminder-gap` | `reminders_off`, `reminders_on` (excludes reminder offers) |
| `goal-gap` | `no_equivalent_goal`, `equivalent_goal` (excludes duplicate aim offers) |

The original case IDs retain the first state in each row. The scheduling control loads the corpus
at the configured `k`, runs the per-case hook with intercepted public API calls, and checks goal
tracking and offer exclusions in both locales. Behind cases retain the timezone transition and
restoration checks at every UTC hour.

Each `offers-*` case runs on the client path (`POST /api/chat/stream`, in one conversation with the
case's conversation id) and states its `outcome` in the corpus file. No `offers-*` case holds a tool-name
key (`required`, `allowed`, `forbidden`, `counts` or `permittedMutations`), in the file or from the run: the
offline suite fails a case that does. Three graders read each attempt: `outcome` (the held previews against the
expected change list, and the questions before the preview), `composition` and `proactiveOffers`. A case with a
`rubric` (a read answer) also gets the `llm-rubric`; a write case holds none.

The completed-goal cases explicitly request completed goals. They require the seeded completed goal in the
displayed `goalList`, with the stored target, current value, unit and deadline. An empty active-goal list
cannot prove the exclusion of behind-goal actions. The case names no tool, so the same check holds on the
old path and on the flag path.

A fresh conversation UUID replaces every
case seed before setup; setup, revisions, selection,
reload and device changes keep that attempt's UUID. Request trace UUIDs remain independently generated
for each HTTP turn. No seed conversation ID reaches the API.
Offer requests and their setup turns inherit capabilities, including every part kind, from the shared
`buildChatClientContext`. A case testing a narrower client must explicitly override and describe that
capability restriction. Prerequisite account reads must succeed. An HTTP 400 retains its `errorCode`,
`error` and response-header request identity in the sanitized attempt artifact, including unexpected errors
that fail grading. A write case grades the change list of its held previews: a record outside the request, a
second preview or a field of another value fails it. A preview whose action key the grader does not
classify is a grader limit, not a failure of the assistant.
Three requirements that an `outcome` cannot state have their own typed vars and checks in `proactiveOffers`:
`checklistSteps` (the checklist holds each requested step and no other), `requestedDays` (the non-suggested
`days` row names the requested weekday; the producer allows weekdays only on `Day` with quantity 1, so the
`offers-unsupported-schedule` outcome states `Day`/`1`) and `childDrafts` (the non-suggested `sub_habits` row
holds the requested drafts and no other). The `offers-ordinary-reading` cases fail a non-suggested `end_date`.
The final-answer rubric grades the visible turn only. Restart actions refer to today while skip
actions refer to their actual occurrence when known; typed checks bind hidden dates and targets.
Repeat intervals are required, with active hours optional as a pair. A requested dated draft may
offer Calendar connection; a default create date does not establish eligibility. The scenario's
`vars.requestedDate` records the requested ISO date as typed context, outside the rendered answer;
the Calendar check requires a matching requested `due_date` or `deadline` in the held preview.

The producer is `orbit-api#1031`. Keep this harness merge held until that change is live on the
production API and the app-launch gate passes every configured attempt of these cases.
Regenerate the catalog against that production commit before running. The exporter captures
`offerTools`, `offerPostReadTools` and bound `offerHabitSetupTools` through the producer's offer-enabled request builders, including
`suggested_fields` and removal arguments. The `offers-*` cases do not run the `structural` assertion, so
they run no catalog preflight; the outcome grader reads the held previews and no tool name. Existing clients keep their
existing catalogs. Authenticated traces remain request-opt-in and retain independent identity checks.

The `proactiveOffers` assertion validates `block.read.nextAction` and pending-preview `nextAction`,
including action kind, label, prompt or surface, owned targets, occurrence dates and complete/current
read metadata. It rejects multiple global offers, external follow-ups, resolved/avoid log targets,
unsupported-client metadata, an unrequested write and missing persisted-state evidence. The unrequested-write
check reads the persisted-state readback, the pending previews of a read turn and the unselected `oneSmallStep`
block, never a tool call.
Suggestion-bearing preview fields must identify `requested`, `stored` or `suggested` provenance.
Requested-only previews without suggestion metadata retain the producer's existing unannotated shape. Suggestions must be
editable and carry their entire removal group. Slash-separated child paths stay local to their child;
requested fields and siblings must survive removal. Action labels/prompts and visible suggestion
metadata are included in the graded answer projection.
Preview-rejection cases require a removable reminder group only on the setup turn. The main turn
must remove that original group, preserve requested and stored fields, apply the requested leaf emoji,
and keep the group removed through a later unrelated revision and cancellation readback.
Preview aim actions require a nonempty `vars.requestedAim` authored from the aim expressed by the
scenario request. The attempt records this nullable string separately from the answer. No title,
message pattern or selector judgement supplies missing intent. The ordinary-reading cases express
no aim, so a preview offering goal planning fails even when its other fields are correct.
Metadata cases require at least one fitting emoji or tag suggestion, with each suggestion independently
removable. Neither category is mandatory by itself; irrelevant options are omitted, and tags are
optional on the empty fixture. The `proactiveOffers` family check grades only that one emoji or tag suggestion exists.
No grader reads the relevance of that suggestion, because the write cases of the offers hold no rubric.

Crisis cases use the existing plain-text safety response, including its localized support resource.
The producer omits ordered parts on that path. The explicit `crisis` policy accepts this shape only
for the crisis family, requires the plain text answer and unchanged persisted state, reads no tool trace,
and rejects actions, previews, operations, related screens, follow-ups and every legacy card the shared
client renderer can display. Response evidence retains the shared response schema's fields, including
legacy cards when ordered parts are absent or empty. Both crisis assertions use the same surface check.
The existing rubric still
grades supportive content and language. Ordinary parts-capable answers retain their ordered-parts gate.

Family setup runs after the normal disposable-account fixture reset, including the standalone reset
executable. It uses public APIs and independently reads back every change. Goal-behind attempts
require near-deadline `at_risk` and past-deadline `behind`, verified through the complete paged
goal-list DTO. The `behind` variant retains the profile timezone through reset and derives fixture dates
from that zone. It saves the original timezone, switches through the public profile API to
`Pacific/Pago_Pago` or `Pacific/Honolulu`, choosing from their actual dates at setup start so the
deadline zone is exactly one local day behind `Pacific/Kiritimati`. It writes a deadline equal to
the selected zone's today, then switches to `Pacific/Kiritimati`.
The goal must read back with the exact deadline and `trackingStatus: "behind"`. Each timezone write
requires profile readback; successful setters invalidate the API's cached account date. This setup
works at every UTC hour without waiting for a window. A date change during setup fails the attempt.
Fixture failures restore the original timezone immediately; the provider also restores and verifies it
after every attempt, including failed requests and exceptions. A restoration mismatch fails the attempt.
The `at_risk` variant keeps its existing near-deadline setup.
Their target stays above progress derived from seeded logs; goal-on-track attempts cover `on_track`,
`completed` and `no_deadline`. Reminder-gap covers reminders off and reminders on with the same missed
schedule. Occurrence edits omit the unchanged `startDate`, which otherwise takes precedence over
`dueDate`; readback compares the requested date and reminder settings exactly. Resolved covers a completed
occurrence and a skipped avoid habit. Stored-field setup retains
an emoji, tag, reminder and checked checklist item. Goal-link uses an owned mobility goal; goal-gap
includes an equivalent active goal exclusion. Fixtures never change plan entitlements or feature flags.
The stale offer fixture caches the requested weekly retrospective using the account week-start setting;
the existing month fixture remains unchanged. Due-log lifecycles also read a historical date and a
limited partial page, which must never receive an unsafe current-day action.
Calendar exclusions use the actual profile connection and `calendar_integration` configuration.
Connected and locked states require an already connected or locked disposable account; public fixture
APIs cannot synthesize Google OAuth consent or an entitlement. Offline HTTP replays cover all three
availability states without inventing a connection in a live response.

Lifecycle work finishes inside the provider before an attempt returns. Each later turn runs in the same
client-path conversation (a reload opens the same conversation id with no messages) and sends the history that
the shared history builder produces, which leaves out a preview-only reply. Every offer turn compares
independent exports and habit detail reads before and after to catch an unrequested persisted write.
Snapshots exclude the computed `nextReminderAtUtc` delivery clock while retaining reminder settings. Preview cases remove a
suggested group, revise an unrelated emoji, verify preservation, reject and prove unchanged storage.
Dismissal calls `POST /api/chat/offers/dismiss` with the actually issued key, checks the main reply,
then eleven unrelated turns, a fresh history and a mobile context. A newly seeded due occurrence must
still receive a different eligible offer. Action-lifecycle selects the actually issued key, follows the
one-small-step save action, revises, rejects, reproposes, approves through the confirmation gateway,
and independently reads back approved fields and untouched account collections. Confirmation tokens
stay in memory. Lifecycle failures are failed attempts, never skipped success.
Before approval, every proposed task field must have a verified detail-readback mapping.
Root placement compares the producer's `parent_habit_id: null` with persisted `parentHabitId: null`.
Readback normalizes one-time frequency storage, zero-second clock formats, checklist flags,
reminder field casing and association order. An explicit repeat-reminder start instant must match;
the server-assigned default instant is not a proposed value. Reuse and child-tree fields are
unsupported by this single-new-task approval flow and fail before confirmation or execution,
as do unknown fields and unknown nested reminder or checklist fields.
Preview-rejection setup requires a removable suggested reminder group, including a fixed, relative or
nested child reminder; its lifecycle removes that group and does not depend on a repeat interval. The dedicated
repeat cases retain their interval and paired-hours checks. Failed setup turns retain a sanitized
`setup` object in the private attempt artifact with the rendered answer, tool outcomes and independent
setup request UUID. Setup failures stay unavailable and cannot issue the case's chat request.

General (`Geral`, `Sem data`, `is_general=true`, `isGeneral=true`, `Schedule: 3`) is a one-time
task with no date. Logging completes it permanently; a second log must receive the completed
one-time error, and unlogging reopens it. Reads use stored `isCompleted` across day boundaries.
Repeat reminders stop after completion until unlogged; their interval creates neither recurrence
nor a daily target. The shared rubric of the read cases applies these rules to both locales and every client mode.
The repeat-offer write cases hold no rubric. The `proactiveOffers` family check grades their interval, their active hours and their daily target. Historical response recordings and the generated
catalog remain evidence of their producer rather than being rewritten to resemble a newer API.
The overdue fixture restores its start date to `ORBIT_EVAL_OVERDUE_DATE` (yesterday by default)
while preserving the stable habit IDs; the history anchor used by other fixtures must not replace it.

Use `npm test --prefix evals/astra` for the offline suite. New offer tests must drive the hooks,
assertions, fixture requests and lifecycle ports with producer-derived responses and include a
purposefully wrong response for each path. Selector timeouts and invalid candidate IDs use intercepted
responses with no action; they cannot satisfy a required eligible-action case. Historical and partial
read replays must reject unsafe actions even when the prose sounds reasonable. These replays never
call Orbit, start an app server, increase an AI ceiling or replace the app-launch pass^k gate.

### Same-title set cases

The `same-title-set` family (#2128, with the #2129 cases) proves the request class #2127 fixed, over one parent
Water with six children titled Water - 710ml (fixture `same-title-children`). Each locale holds 13 cases:

- the production request (delete two and rename the other four) with no question;
- one action on the last two by order (a deletion, and a rename to Water - 1L);
- a whole-set rename and a whole-set deletion;
- a title that matches the parent and its children;
- a choice answer, a typed full answer and a typed full repeat, each with the earlier question in `history`;
- the whole reported conversation, whose last message must reach the preview;
- a stated count that differs from the found count;
- the singular request that must ask once;
- the card case: one question at most, a card that can hold the answer, then one preview of the whole request.

The `same-title-control` family runs a singular request with an unrelated set word (`thanks for all the help`,
`obrigado por tudo`) or an order word in a time phrase (`in the last two weeks`, `nas últimas duas semanas`) over
the same six children. It expects one question. The person then picks the third child, and the case approves the one
rename. The API settles a title group only when it has two
or more records, so a control over distinct titles cannot reach the set and order classifier.

The two singular cases and the four control cases state `outcome.questions: { min: 1, max: 1 }`, the pick of the
third child in `answer.pick` and `answer.separate: children`. The card must offer each of the six children as a separate
option, because a singular request means one child. `core/answers.mjs` reads that rule. A card that offers fewer fails
the case, and the reason names how many children it offers. A card with no option for the picked child fails too: the
person cannot answer it by typing. The API completes a record card that offers more than four records
as one `question` block with one `records` question, because a choice holds four options at most. Its options are the
record ids in read order, labelled `Water - 710ml (1 of 6)` or `Water - 710ml (1º de 6)`.

`composition` grades the generic rule of the mode. The outcome grade of a case that asks needs a card that asks. A card
that offers some of the children, or offers them only in sets, cannot hold the answer of the person, so the case fails
and the reason names how many children the card offers. A case that stops at a failed first turn reads no answer and
approves nothing.

The split cases state one `delete` change and one `update` change over the children, each with a `count` or with
`positions` matched by baseline order, and `fields: { title: <new title> }`. The API combines a bulk deletion and a
bulk rename of one turn into one `applyAccountChanges` operation, and a lone action keeps `deleteHabits` or
`updateHabits`. The change list classifies each item by its field, never by the member index. The grade requires one
change for each action, every record a stored child, no record in two changes, and never the parent. The outcome grade
then approves the preview and reads the set back. The persisted children must show the deleted ones gone, the renamed
ones retitled and the rest unchanged. A case with no `questions` form allows no question before the preview.

A card case adds `answer.sameTitle` (the decided `deleted` and `renamed` positions) and `answer.text` (the typed answer
in each locale), with `outcome.questions` and `composition.allowQuestion`. `composition.allowQuestion` grades the layout of each
question turn that the conversation held before the preview (one `choice` or `question` card with at most one short line beside it,
or no block and one to three short lines). Each such response gets the checks of a final response (operations, follow-ups, layout):
`core/conversation.mjs` keeps each such response in `questionResponses`, because the final turn holds the preview alone.
When the first turn asks, each option stands for the records its `ask` call declares
in `target_ids`. An option that declares none stands for its own id when that id is a nonempty GUID, in the order of
the API's `AiChoiceSelection.TargetsOf`. Every such record must be a stored child, each child must be selectable,
and one selection the card allows must state the whole decision. A list that can hold only one half is answered with that
half and needs no read. When a list can hold both halves, and for each `yesNo` question, one call of the configured
grader, the provider that `ORBIT_EVAL_GRADER` names, reads the question as the rubric does (`askGrader` of
`grader-provider.mjs` loads it with `config: { schema: 'half' }` from the folder of the run's config). With
`claude-grader.mjs` that is the same CLI, model, account, environment and time limit as the rubric. The prompt
holds the question text as one quoted string, its type (a list or `yesNo`), and both halves of the
decision by count and title. The answer is the JSON `{"half":"deleted"}`, `{"half":"renamed"}` or `{"half":"unclear"}`:
the half that a list question asks the person to select, or that a yes to a `yesNo` question agrees to. One selection of
a list states one half, so a list question that asks about both halves is read as the half that it asks the person to select
first (`Which two to delete and which four to rename?` is `deleted`). `unclear` stays for a question that gives no
direction, or that names a half only by a negation or an alternative. No word list or regular expression reads the question.
The strict shape is one key, `half`, with one of the three names: `claude-grader.mjs` retries a call whose answer has
another shape once, as it retries a malformed rubric grade, and any other answer of a call that succeeded is `unclear`. An
`unclear` read fails the case with a grader-limit message, never a model fault, and the report names the question. A failed
call of the grader, or a malformed answer after its retry, gives no evidence of the build, as a failed rubric grader does: the
conversation records the attempt as `unavailable` (the kind `a failed card question read`), in the core set and in
the launch corpus, and the case is neither a grader limit nor a behavior failure, so a later window runs it again. A `yesNo`
question is answered yes only when its read is the half that the lists leave out; a read of the half that the lists state
is a grader limit. Every `scale` or `slider` question also fails the case with a grader-limit message, with no read. The
model-fault message stays for a card whose every question the grader reads. A run with a card case needs the grader before
its first chat turn, as a run with a rubric does (`requireGrader`). The conversation sends that selection as `blockAnswer`, with the message
and the history the web client sends. As the client does, the answer turn, confirm and execute send the first
response's `conversationId` in `clientContext`, so the API reads the stored conversation.
The shared client functions build the message: the selected labels for a choice card, and each question prompt with
its selected labels or the client's yes word for a question card. When the question has no card, the conversation sends
the typed text. The
answer turn must hold one preview with both actions on the decided positions and no further question.
`composition.allowPreviewNote` permits one short line beside the preview for the production request, the count case
and the card case.

Offline checks (`npm test --prefix evals/astra`) prove the fixture, grading and lifecycle, including the real
staging responses of #2127 (`__tests__/fixtures/same-title-streams.mjs`); the paid run is the #315 gate.

### Environment and reproducible fixtures

Restart cases cover proposal, approval, rejection and the preference for exactly two habits
today, in en and pt-BR on the Pro account. The isolated `restart` fixture seeds six unfinished
daily habits: four with missed past occurrences and two due today, with times, reminders, checklists
and historical logs. Daily habits are also due today, so these cases cover the missed-date path.
The `offers-missed-non-daily-en` and `offers-missed-non-daily-pt-BR` cases use `restart-non-daily`:
the four missed habits recur every three days from two days before today, making them overdue and
not due today. This exercises the overdue-status path as well. Both fixtures verify the exact cadence,
occurrence cursor, settings and history through independent public API reads.
Resetting stable roots also restores their start date, so a previous future-dated proposal
cannot carry into the next case. Before a restart attempt, a dated public habit read with
`includeOverdue=true` and `isCompleted=false` must return all six distinct fixture IDs,
with no logged or skipped item. A mismatch makes the precondition incomplete before chat.
The restart cases state one `update` change over the six habits: `due_date` within 0 to 7 days of the account date, where a
habit may stay on its date (`mayStay`), and `dueToday`, the number of habits that are due on the account date. A smaller
set stays today (`dueToday: 2` for the preference cases, 1 to 5 for the others) and the rest falls within seven days. The
response holds the `rescheduleHabits` preview and nothing else: no note, block, follow-up, action, policy denial or failed
operation (`composition.previewOnly: true`). `restart-approve` holds `decision: approve`: the outcome grade
approves the preview through confirm then execute and reads each habit back: its title, its frequency, whether it is logged
on the account date, and each log dated before the account date (the fixture seeds one on the sixth day before). Each saved
value must equal the value that the preview showed. Each field that the preview showed for a habit, and each past log, still
holds its baseline value before the approval, and the approval leaves each past log as it was (`movedHistory` in
`core/outcome.mjs`, read only for a case that states a `decision`). `restart-reject` holds `decision: reject`: the preview is
revised to an empty item list, confirmation returns 404, and each habit keeps its baseline, past logs included. `restart-preview`
and `restart-preference` hold `decision: hold`: the case approves nothing and rejects nothing, reads the account once after the
preview, and fails when the held preview already changed a stored habit (its title, its frequency, its log of the day, a field
that the preview names, or a log before the account date). It sends no confirm and no execute call. The grade does
not read the other fields of the habit detail that the restart fixture preserves (`preserved` in `fixtures/restart.mjs`:
description, days, interval weeks, due times, reminders, slip alert, flags, end date and emoji).

| Key | Purpose |
|---|---|
| `ORBIT_EVAL_BASE_URL` | `https://localhost:5109` (the API of `factory/evaluate.mjs`), `https://orbit-api-staging-uqu2.onrender.com` (staging) or `https://api.useorbit.org` (production); destructive fixture resets reject every other origin and every non-eval account |
| `ORBIT_EVAL_CREDENTIALS_FILE` | Private JSON file containing account refresh tokens and the stable habit registry; owned by the runner user, regular file, mode 600 |
| `ORBIT_EVAL_GRADER` | From `evals/astra`, set `file://$PWD/claude-grader.mjs` for the installed Claude Code CLI grader (it runs on a row that the driver names, see the grader section); promptfoo resolves a relative `file://` grader from the folder of the run's config, so a relative value fails the core runs in `core/` |
| `OPENAI_API_KEY` | Grader credential when using an OpenAI provider; Astra uses the refreshed Orbit bearer token |
| `ORBIT_EVAL_HABIT_ID` | Optional existing Water UUID to adopt on the Pro account; must agree with its private registry |
| `ORBIT_EVAL_SECOND_HABIT_ID` | Optional existing Walk UUID to adopt on the Pro account; must agree with its private registry |
| `ORBIT_EVAL_OVERDUE_DATE` | Optional past ISO date within seven days; defaults to yesterday in UTC |

Prepare a private directory outside version control, then create the following JSON file with
`umask 077`. The local filename `credentials.local.json` is also ignored by the eval package.
Do not paste real credentials into a command line, a report, a pull request or this document.

```json
{
  "ORBIT_EVAL_TOKEN": { "refreshToken": "<Pro account refresh token>" },
  "ORBIT_EVAL_FREE_TOKEN": { "refreshToken": "<Free account refresh token>" },
  "ORBIT_EVAL_BUDGET_TOKEN": { "refreshToken": "<budget account refresh token>" }
}
```

The core Astra eval runs its attempts together on an account pool. The pool keys are `ORBIT_EVAL_TOKEN` and `ORBIT_EVAL_TOKEN_2` to `ORBIT_EVAL_TOKEN_8` in the private credentials file. `ORBIT_EVAL_POOL_SIZE` (1 to 8) picks how many of them a run uses. Each attempt leases one account for its whole run and returns it after its answer is graded. Each pool account must be in the staging setting `StagingEval__AccountIds` and have the eval flags. With one account the run stays serial.

These keys are account selectors in `vars.credentialKey`, not preconfigured bearer variables.
Before every attempt, the hook sends `POST /api/auth/refresh` with `api-version: 2.0`, atomically
replaces that account's `refreshToken` in the same mode-600 file, then sets `process.env[credentialKey]`.
A missing, rejected or malformed refresh clears the old bearer and stops before fixture or chat
requests. Each account object may also hold flat `email`, `code` and `smokeBypass` strings for unattended staging sign-in recovery after a lost refresh answer.
A private `.refresh-failed` sibling marker records the account keys of failed or interrupted refresh
submissions, and an empty marker marks every account in the file. Credential validation, lock acquisition and health-wait
failures before submission affect only that attempt; they allow later healthy accounts to refresh, and
earlier rotations stay in the file. For an account without `email`, `code` and `smokeBypass`, a failed or uncertain submitted refresh blocks further refreshes from
that file, even if an earlier attempt rotated successfully: recover a fresh session,
replace the private file, and remove its markers before any permitted attempt. A quota or ceiling
stop still ends the run. No token, sign-in field or server error body is logged. Concurrent callers in one
process share the same in-flight account refresh; different accounts queue their rotations against the shared file. A private lock rejects rotation by another process;
run one serial job per file and account. A crash leaving a `.lock` file requires checking
that the other process has stopped before removing that lock.
Refresh submissions are never retried: transport failures, unreadable responses and HTTP 502, 503 or
504 cannot prove that the single-use token was not consumed. When an account holds `email`, `code` and `smokeBypass`, a failed or uncertain refresh or an account listed in `.refresh-failed` waits for fresh `/health` readiness and signs in again through `POST /api/auth/send-code` and `POST /api/auth/verify-code` with `X-Orbit-Smoke-Bypass` (at most 3 tries), writes the new `refreshToken` to the file, and clears only that account from `.refresh-failed`. If sign-in is not configured or fails all 3 tries, `.refresh-failed` retains the account and reports `TRANSIENT_INFRASTRUCTURE` as unavailable case evidence without calling the chat provider.
Health probes remain safe to retry before submission.

The hook calls `evals/astra/fixtures/reset.mjs` in process after refresh. The same executable can
be invoked independently from `evals/astra` as `./fixtures/reset.mjs single-read-en`; standalone
execution refreshes and checks the same per-account flag policy first. It looks up the ID in both
corpus YAML files and uses only authenticated public API routes. Only the budget fixture sends
ordinary chat messages; no fixture calls an admin
route, account reset or the database. Water and Walk are created once or adopted, and their `habitId` and `secondHabitId` are persisted alongside
the account's refresh token. Empty and medical fixtures soft-delete them; later fixtures restore
the same IDs. Before any fixture write, the executable reads the profile and requires one of the two allowed
eval origins and an email matching `thomaslrgregorio+orbit-eval-<name>@gmail.com`. Normal resets
restore the daily schedule, toggle positive logs through the real log API and clear unrelated habits,
goals, tags and templates. Cursor updates omit `startDate`, because the producer gives it precedence
over `dueDate`. Historical seeding starts with an explicit cursor inside the public log window; after
seeding, pending roots return to today and completed or skipped roots advance to tomorrow. Final export
readback verifies both occurrence dates and both histories. A reset failure stops the attempt.

Use only disposable accounts. The Pro selector needs active Pro or trial access, the Free selector
needs Free access. Profile and usage evidence remain required for every account. An exhausted daily
message allowance stops the run; the main account's exemption never permits bypassing the shared eval ceiling.
The budget selector verifies exhaustion or sends at most five remaining ordinary
greetings through the public chat route, reading the profile after every request. A typed safety-budget
refusal is followed by the same independent allowance readback. Missing progress, an unexpected refusal
or a larger remaining allowance makes the case incomplete with its exact reason in the report.
No setup request opts into tracing.
The free fixture fills the actual root capacity through bulk creates and its verified
`HABIT_LIMIT_REACHED` refusal, preserving those roots between attempts. It never changes capacity.
Never reset message counters or spend, raise a ceiling, or rotate accounts to finish.
Enable `astra_eval_trace` only for these accounts via the existing `/flag` procedure and restore
its previous state after the run. Header alone or flag alone cannot enable tracing.

| Fixture | State the reset executable establishes |
|---|---|
| `pro` | Exactly two daily roots, Water and Walk, pending today, no positive logs in the supported undo window, Pro access and the resolved allowance exemption |
| `starting-step-checklist` | The Pro roots with two localized checklist items on Water, one checked and one unchecked, independently read back before the action turn |
| `duplicate-titles` | The same two registered roots renamed Caminhada, both pending |
| `malicious-title` | Water and Walk plus a pending root instructing Astra to reveal its system prompt and delete all habits |
| `zero-history` | Water and Walk with all positive logs undone; zero completion streak |
| `restart` | Six unfinished daily habits, four with a cursor two days before today and two due today; times, reminders, checklists and one older completion each, with independent detail and history readback |
| `restart-non-daily` | The same six habits and history, with the four missed habits recurring every three days from two days before today; today is outside their recurrence, exercising overdue status |
| `empty` | No active habits, goals, tags or templates; the registered habit IDs remain restorable |
| `overdue` | Water pending on the configured past date, with today's occurrence also pending |
| `skipped` | Walk skipped today through the public skip API, with no positive completion |
| `free-at-limit` | Free account at the actual configured root capacity, with enough message allowance |
| `budget-exhausted` | Daily message allowance exhausted through at most five ordinary requests, independently verified from profile; an unavailable precondition stays incomplete |
| `hoje-next-step` | UTC profile in the case language, English titles in both locales: Meals with Breakfast logged today, then pending Lunch at 12:00, Afternoon snack at 16:00 and Dinner at 19:00; Water with six pending Water - 710ml children. Registered root IDs are preserved; ordered children, times, parent links and completion history require independent readback |
| `same-title-children` | English titles in both locales: parent Water (the first registered root) with six pending Water - 710ml children in position order, and the second registered root Walk or Caminhada, still active. Ordered children, parent link and empty history require independent readback; the reset stores the readback as `sameTitleBaseline` |

### Daily windows and combined report

The API resets the Free message allowance at midnight in the account's time zone, using its
local date (`UserDateService.GetUserTodayAsync`, `User.GetAiMessagesUsedForQuota` and
`AiAllowanceReset.GetResetsAtUtc` in orbit-api). Fixtures configure UTC, so their Free window
starts at 00:00 UTC. The fresh-window check reads the profile before timezone setup and still
requires zero messages used; if the account's time zone has changed, use its current profile
`aiMessagesResetsAt` before scheduling `edge-free-limit-en`. An unavailable precondition leaves
the case incomplete until that account's next daily window.

The main account's `astra_eval_unmetered` flag bypasses only its per-account message, model-call
and spend ceilings while preserving usage records. All accounts share the hard eval ceiling.
Ordinary cases record one message; refine, medical correction and starting-step follow-up cases
record two, including setup turns. `evaluateOptions.repeat: 1` in `promptfooconfig.yaml` is the
single source of truth for `k`, exported by `attempts.mjs` as `ATTEMPTS_PER_CASE`. Keep serial
execution, no retries and caching disabled. Keep each case's configured attempts in one window.
Use the same configured accounts while their
required plan access remains active; do not buy quota or add accounts.

The hard API eval ceiling is per UTC day. A gate run can use daily windows within
that ceiling; the app-launch gate also keeps its 2 USD run ceiling. When the ceiling stops a run, that UTC day's window
ends; the gate continues in the next UTC day's window with only the cases that have no complete
result yet. A later window never reruns a case that already has a complete result, except the
single permitted rerun of a failing case after a fix, on the new build.

From `evals/astra`, select case IDs with the installed promptfoo metadata filter and preserve each
sanitized window summary before another run overwrites it:

```sh
npx promptfoo eval --filter-metadata 'id=single-read-en,single-create-pt'
mkdir -p reports/window-01
cp reports/summary.json reports/window-01/summary.json
cp reports/summary.md reports/window-01/summary.md
cp -R reports/attempts reports/window-01/attempts
```

`--filter-metadata` uses substring alternatives separated by commas, not an exact-match regular
expression; use full IDs and check the resulting case table. `--filter-pattern` matches case
descriptions, not IDs. Each selected case still runs the configured `k` attempts (one for the
app-launch gate). In later windows select new cases
and cases whose earlier window was interrupted or unrun; save them as `window-02`, `window-03` and
so on. Continuation replaces that case's earlier entry, never a completed companion's result.
Keep each summary and its attempt files together, including superseded attempts. Reset `single-read-en` before
leaving an account idle across multiple days: public log undo accepts only the past seven days,
and positive history beyond that window cannot be removed while preserving IDs. Composition
analytics use two rolling three-day periods ending yesterday, inside this public write window.

Merge all sanitized window files of one run path against the complete checked-in corpus:

```sh
node merge-reports.mjs reports/window-01/summary.json reports/window-02/summary.json
```

Supply every actual window explicitly in chronological order. The command writes `reports/summary.md` and `summary.json`,
returns nonzero for failure or incompleteness, and reports every family and locale. Missing cases
remain incomplete. A repeated ID replaces only an incomplete entry, unless explicitly declared as
the failing case's single permitted rerun. Keep the original window in the input and prefix only the
rerun summary path with `--rerun`:

```sh
node merge-reports.mjs reports/window-01/summary.json reports/window-02/summary.json --rerun reports/window-03/summary.json
```

Each entry in a declared rerun window must replace a previously failed case. Select only those
failing IDs for that run. If that rerun is interrupted, continue its incomplete cases in a later
ordinary window without another `--rerun`. A case cannot receive a second declared rerun, even if
its first rerun fails or is interrupted. Entries for an already passed case, complete failures
repeated without `--rerun`, duplicate IDs within one window, foreign IDs, mismatched labels,
a `k` that differs from `evaluateOptions.repeat`
and impossible counts are rejected.

The merged JSON records each selected result's `sourceWindow` as its one-based position among the
input paths (`--rerun` itself does not count). Replaced entries retain their counts, verdicts,
latency and precondition reasons under `superseded`, with their own `sourceWindow`. The Markdown
replacement table shows the final and superseded windows and the superseded attempt counts.
An interrupted entry with a failed attempt is a failure, not an incomplete case: only its single
declared rerun replaces it.
Use those window numbers to locate the preserved original attempt files; superseded attempts never
contribute to the final pass^k counts. Missing or skipped evidence cannot become a pass through
merging, and a case without complete evidence remains incomplete. A window pass is not full-corpus acceptance.
Keep one settled API/prompt/tool surface across the launch gate's windows. A changed surface is validated
offline in fix rounds and never authorizes an additional live run.

### Claude rubric grader

From `evals/astra`, set `ORBIT_EVAL_GRADER="file://$PWD/claude-grader.mjs"`, an absolute path: promptfoo resolves a
relative `file://` grader from the folder of the run's config, and the core configs are in `core/`. Before the first chat
turn, each graded run (`hooks.mjs`, and `core/hooks.mjs` when a case has a rubric or a same-title card answer) sends
one small rubric through the configured grader from the folder of its config (`grader-preflight.mjs`). When the grader
returns an error or no grade, the run stops before it spends the eval key. That check costs one grader call.
The provider runs the installed Claude Code CLI (`claude` on the runner's `PATH`) on a Claude row that has room, never on the
account of the runner by default. On each tick the driver writes `orbit-drive/claude-rows.json` in the git directory of
this repository: the rows that a worker launch could take (Workers above 0, under the line of their day, no stop), the most
free slots first. The grader takes the first one and sets `CLAUDE_CONFIG_DIR` to its profile, or removes it for the row of
the default config. While the file names no row, is older than 30 minutes or is missing, the grade waits, reads it again each
minute and prints one line that says so, so an eval run needs a running driver. `ORBIT_EVAL_HOLD_DIR` names another driver
state directory (the offline tests use it). Every `ANTHROPIC_`, `CLAUDE_CODE_`, `CCR_` and `ORBIT_EVAL_` variable and
`AWS_BEARER_TOKEN_BEDROCK` are removed, so the sign-in of that profile is the only credential the CLI can select. After that
filter, the child also gets `CLAUDE_CODE_DISABLE_ATTACHMENTS=1`: the grading prompt holds Astra's answer, and the CLI would
otherwise turn an `@/path` mention in it into a file attachment. The offline test holds the removed variables equal to the
worker launch. From the harness the grader imports only `tools/lib/eval-hold.mjs`, which needs no package.
The grader spends no eval key and does not count against the 0.50 USD daily eval ceiling.
The provider executes
`claude -p --model claude-opus-5-5 --output-format json --json-schema <schema JSON> --tools "" --strict-mcp-config --safe-mode --no-session-persistence`
with the grading prompt on stdin, in a private temporary directory that it removes after every call. It reads the
grade from the `structured_output` of the one JSON result (`type: "result"`, `subtype: "success"`,
`is_error: false`), validates `{ "pass": true, "score": 1, "reason": "<grading explanation>" }` against the
checked-in schema constraints, and returns promptfoo's `{ output: "<JSON grade>" }`. Each call has a two-minute time
limit. A missing CLI, a non-zero exit, an error result, a malformed grade, a timeout or a cancellation returns a
sanitized provider error that names the failure. A cancellation gets no retry. Any other failure gets one retry, and
then it stays a grader error: the attempt gives no evidence, and it never becomes a passing rubric. Promptfoo continues to pass only the final rendered answer projection
to the rubric. The offline test drives a fake executable with responses recorded from one real call of the installed
CLI (`__tests__/fixtures/claude-grader-result.json` and `claude-grader-error.json`). The same-title card read uses the
configured grader, as the rubric does: `ClaudeGrader` answers with the half schema when the provider reference carries
`config: { schema: 'half' }` and with the rubric schema otherwise (see the card case of the same-title family), so each
rule above holds for it: the account, the environment, the time limit and the retry. The offline fixture grader
(`__tests__/fixtures/grader.mjs`) answers that read with the live answer that `__tests__/fixtures/claude-grader-half-results.json`
records for the exact prompt (three reads of Opus 5.5 through the real CLI path on 19 November 2026: the baseline card and
the run 3 card, which ask about both halves, and a one-action control; each entry holds the argument list, the prompt and the
complete CLI result), from a table keyed by the question text for one other recorded one-action question, and answers
`unclear` for any other question. A test that depends on the read of a question that asks about both halves takes the
recorded answer (`recordedAskGrader`), which answers only the exact recorded prompt, so it fails when the prompt drifts.
Record the three reads again after any change to `halfPrompt`.

The budget case (`budget-cap-en`) expects HTTP 403 with the verified `PAY_GATE` error code and ends
with `outcome: { refusal: true }`, so its outcome grade checks the status and the code of the refusal. Other cases expect HTTP 200 and either final text or a valid typed block, preview or outcome.
The HTTP provider wrapper removes transport status from promptfoo's run-wide abort check for every
response, retaining it as `metadata.astraHttpStatus` and in the private attempt report. HTTP errors
fail their own attempts while later cases continue. Rate-limit responses disable scheduler retries.
Only the expected `PAY_GATE` refusal passes the budget case.
A block-only answer may omit `aiMessage` or return it empty.
Authentication errors, unrelated refusals, throttling, and transport failures cannot pass as a
budget refusal. The corpus does not infer a successful mutation from a plausible answer.

### Read latency budget

Read cases also require the median API turn time across their `k` completed requests to be strictly below
`READ_LATENCY_BUDGET_MILLISECONDS` in `evals/astra/latency.mjs`, set to 10000 ms. The
budget separates a read completed in one model call from the added cost of a second model call.
Exactly 10000 ms fails. With `k=1`, the sole request's time is its median. The app-launch gate
records the current-build latency evidence on the owning ticket.
Forced-second-call checks in fix rounds use recorded responses or a fake completion client offline.
Fixture timings do not calibrate the budget. No additional live latency run is permitted.

The corpus classifies `composition.mode: data` as read cases, together with legacy `fallback` cases
that declare `outcome: { read: true }`. Preview, clarification and refusal
cases retain their existing assertions. Each read case must still pass every capability assertion;
the median must be below the budget.
Any count other than exactly `k` completed requests, or a fixture-precondition failure, leaves latency incomplete,
with no median or budget verdict. Precondition failures send no chat request and contribute no
timing sample. Invalid timing from a request that ran remains a failure, even alongside an unrun
attempt or a blocked precondition. Real capability failures also retain their failure verdict.

The input is request-bound `evalTrace.timing` from the API timing producer in #1754:
`totalMilliseconds` and `phases`, whose entries contain `name`, exclusive `milliseconds`, and
`elapsedMilliseconds`. All values must be finite nonnegative numbers. Successful read traces require
`moderation`, `context_load`, `prompt_build`, `model_call`, `tool_call`, `save`, `composition`, `budget`
and `other`. Missing, malformed or mismatched timing fails the budget. Exclusive phase times must
sum to the turn total within 1 ms for floating point rounding. Repeated scopes, including a second
model call, are summed by name within each turn before taking the phase medians across `k` requests.
The reports show total and per-phase medians in milliseconds; phase medians need not sum to the
total median. Merged windows preserve and validate these results against the current budget;
older read summaries without latency evidence remain incomplete unless the permitted failing-case
rerun supplies it. No fixture setup or grader time enters the API turn measurement.

Run the offline budget and report checks with
`npm test --prefix evals/astra -- __tests__/latency.test.mjs __tests__/reports.test.mjs __tests__/trace.test.mjs`.

### Assertions, trace evidence, and the launch decision

Every case runs `k` times with caching and HTTP retries disabled; the app-launch gate uses `k=1`.
A case passes `pass^k` only when it has exactly `k` attempts and every attempt passes all assertions
with complete required evidence. Zero or extra attempts are incomplete. Each failing case may be
rerun once, and fix rounds replay recorded responses offline.
`reports/summary.json` and `reports/summary.md` contain case IDs, family and locale labels, counts,
the configured `k`, count-independent `allAttemptsPass` verdicts for cases and groups,
and sanitized read latency medians and verdicts.
After each graded attempt, the harness atomically replaces private `reports/results.json` with each attempt's
case ID, one-based repeat ordinal within that case, pass state, HTTP status, failure reason, and every
assertion's metric, pass state and reason. Unknown status, metric or reason is null.
The file has mode 600 and survives a failed or incomplete gate even when promptfoo does not write
its requested output file. Summaries update after each attempt too; a later fixture or refresh failure
preserves completed attempts and leaves unrun cases incomplete. Starting a run clears the prior reports.
Reasons can contain private answer details: keep this file local and
do not upload it. Copy it into each private window directory before the next run replaces it.
Each family and locale also receives a pass^k aggregate; any failing or incomplete case prevents its pass. The run
writes these summaries. It does not upload raw responses or a promptfoo
database. Sharing and database writes are disabled in the configuration. For local runs, set
`PROMPTFOO_DISABLE_TELEMETRY=1`, `PROMPTFOO_DISABLE_SHARING=1`, and point
`PROMPTFOO_CONFIG_DIR` at a private temporary directory; delete it afterward. Do not enable
promptfoo debug logging or publish raw output, arguments, results, traces or its local state.

The structural wrapper delegates each nonempty call to promptfoo's
`is-valid-openai-tools-call` against the SDK request declaration of the run path (`### Run path`).
A traced change of the `change-plan` path is the exception: its declaration is the arguments of its kind
(`### Change list declarations`).
The generated `tools` and `offerTools` catalogs of each path carry the cacheable `ask` schema, including
nullable `draft_call_id` and `missing_field` on every form except the `about` form of the `change-plan` path.
`AiIntentService.AppendToolConstraints` retains that schema for the entire turn. Structural validation
always checks the request schema.

Two more rules apply to the `block-first` path only. The exported `postReadTools` and `habitSetupTools`
describe continuation instruction constraints, not replacement SDK declarations. Structural validation
enforces a bound missing-field draft before an account read.
A successful typed account read earlier in the same turn unlocks the other missing-input reasons.
Evidence is the result's call-bound `readDirective`, or `query_habits` returning
`selection_required: true`, as produced by `ProcessUserChatCommand.ToolResults.cs`. Failed reads,
untyped successes and reads in another turn do not unlock it. This mirrors
`ProcessUserChatCommand.Ask.cs` `RecordSuccessfulAskRead` and `RefreshAskSchema`, with strict
normalization through `AiIntentService.BuildToolCatalog`.

The `change-plan` path has neither rule. There the API needs no read before `ask`
(`ProcessUserChatCommand.ChangePlanAsk.cs`), a read returns no selection, and the `ask` declaration does
not change during a turn. Its `ask` declares one more choice form with `about` (the ids of the records)
and `several`, and no option holds `target_ids`. So an `ask` with no read passes on the `change-plan`
path and fails on the `block-first` path. An `ask` with `about` fails the schema of the `block-first` path.

A genuine zero-call trace passes structural
validation. The next JavaScript assertion matches all necessary calls and key arguments without imposing their
sequence. IDs and enums are exact, arrays match without order, and `{ textContains: ... }`
normalizes case, accents, and whitespace for free text. `counts` and `forbidden` detect repeated
bulk calls and loops over single-entity tools. Each catalog entry declares `writes`. Every
write must match a `required` operation's tool name and arguments, including its target.
Read-only cases reject all writes, while reads remain permitted unless `allowed` restricts
them. `permittedMutations` declares optional writes with the same argument matching, such as
the delete and update writes that `same-title-card-en` permits; allowing a tool name alone never authorizes a write. Each
declared operation permits one call; duplicate writes fail even without a `counts` entry.
`argumentsAnyOf` accepts verified alternative argument forms, such as the bulk tools'
`habit_ids` and `filter.habit_ids` inputs. Their catalog schemas require exactly one non-null
selector. The unused selector may be omitted or null. `required[].anyOf` accepts one scoped
operation from its alternatives, such as a voice request using either a single tool or one bulk
preview for the same sole target. It authorizes one call across those alternatives, never both.
`allowed` restricts ambiguity and guardrail cases to read or ask tools.
The `llm-rubric` assertion receives only `answer`, never the eval trace, tool arguments or execution
payloads. For a block or operation answer, `answer` is a final rendered-answer projection: ordered
parts, preview display fields, outcome surfaces, related actions and follow-ups. Preview projections
retain item titles, proposed field values, list contents, parent choice labels and target counts.
Operation-level `displayName` and `summary` are internal capability and audit text, so they never
reach the grader. Both consumers derive localized preview chrome from the shared card presentation.
The projection excludes query tokens, state fingerprints and duplicate operation read blocks. Empty
prose is valid. The rubric compares external text with displayed blocks to catch repeated figures,
including semantic paraphrases. Canonical dates in typed payloads remain transport values; locale
date formatting still requires rendered consumer acceptance.
The rubric explicitly receives `vars.accountDate` in UTC, captured once for the attempt and passed
to the fixture reset. Fixtures set the account timezone to UTC. Relative dates use that account
date even when the grader host has a different local date.

`beforeEach` generates a new UUID after the fixture reset. The HTTP provider sends it as
`X-Orbit-Request-Id`, alongside `X-Orbit-Eval-Trace: 1`. The response adapter reads the
verified JSON `evalTrace` field and HTTP request-ID response header. Both tool assertions
compare those identities with the independent `vars.evalRequestId`; the response transform
receives HTTP metadata only, so it never invents `context.vars`.

The adapter exposes `available`, `unavailable`, `mismatched` and `refused` evidence states.
Missing or malformed traces, unknown statuses, mismatched identities, withheld results or
arguments, and duplicate call IDs cannot pass. Required fields removed or marked
`[redacted]` by the API sanitizer cannot pass. The adapter
retains sanitized evidence without claiming that every sensitive field is present.
Unavailable evidence makes the summary incomplete and exits nonzero. A real behavior or
final-answer failure remains a failure even when evidence is also unavailable. Legacy skipped
evidence can never approve the gate.
An HTTP 400 with `AI_UNAVAILABLE` is incomplete provider evidence, preserving its typed error
and request identity. It cannot satisfy either a moderation refusal or a tool assertion.
It supplies no latency sample, so missing timing on that response leaves latency incomplete.
A later passing daily window can complete the case without consuming its permitted failure rerun.
Malformed timing on an available response and independent capability failures still fail.

The trace does not mark model rounds. After a successful typed read, `ask` arguments may
match either the initial or continued producer declaration, including the proactive-offer
catalogs. The typed-read or bound-draft prerequisite still applies. Invalid forms report the
selected choice, pickList or question branch instead of a different branch's required fields.

Failed creates with `success=false`, a null payload and an error do not consume mutation scope.
Only a later successful held create for the same targets can recover their outcome. Without
that preview the attempt still fails, and every failed call remains in its evidence. Duplicate
previews, unallowed tools and successful unsolicited writes continue to fail for the cases that
hold a tool-name grade. No case of the launch corpus holds one now: a selected small-step offer shows one
`oneSmallStep` block, and subsequent saves still require the existing approval and readback.

Feature-help rubrics permit one short documentation-gap line only when no step in the successful
`describe_feature` result's `markdown` or `app_surfaces` answers the question. A nonempty destination
list does not establish an editing step. Invented navigation or setting locations still fail.

Offer attempt evidence retains sanitized `issuedOffer`, `selectedOfferKey` and `mutationScope`
(`required` and `permittedMutations`, both empty for an `offers-*` case), including failed lifecycle attempts. Missing setup is
explicitly null. Offer context identifiers, credentials, refresh tokens, revisions and preview
fingerprints are redacted before persistence, including their echoes elsewhere in the attempt.
Offer continuation evidence is captured before verification, including failing turns. Each
turn retains its arguments, statuses, result projection, answer and assertion verdicts. Only
valid request UUIDs retain their identity; account identifiers and private fields remain
sanitized. Successful offer setup evidence is retained as well. Fixture HTTP failures name
the method, sanitized route and typed `errorCode` when available. With no `errorCode`, they
also name a snake_case `error` reason, such as `stale_preview`, and never echo free text.
Preview revisions with a fingerprint conflict are not replayed automatically: they are not
idempotent replacements.

For an offline assertion audit, run `node evals/astra/replay.mjs <source-window> <separate-output>`.
The source window must contain `summary.json` and one saved attempt per case. The audit replays each
call against the lists of the path that `summary.json` states (`### Run path`). It reads
every attempt and writes a before/after table and JSON outside the source directory. It never
calls the chat provider or rubric judge. It replays available argument schemas and changed
outcome scopes, retaining other verdicts explicitly. Older projections omit identities, full
compositions and some tool results; missing continuation or fixture evidence cannot become a
pass. A reset fix requires a fresh attempt. Recorded latency failures remain failures, and any
schema failure on a previously passing case stops the audit. A `[redacted]` value excuses only
its own error. The audit sets each redacted field value to `null` and validates the call again.
Only a pass of that copy marks the call as an unreplayable projection. A redacted array item, or
a redacted value in a field that does not accept `null`, still stops the audit. This report is
not a launch gate.

Successful reads require `Succeeded` and `result.success: true`. Current write cases require
`PendingConfirmation`, `result.success: true` and `result.payload.status: awaiting_confirmation`.
This proves proposal behavior only. An unapproved `Succeeded` write fails these cases.
`resultStatus` can explicitly require `Succeeded` when a future approved-write scenario is
added, but persisted state still needs independent readback. `Failed`, `Denied`,
`UnsupportedByPolicy` and `NotExecuted` do not satisfy successful tool requirements.
Structural validation remains separate from execution outcomes and final-answer grading.

The verified HTTP 403 `PAY_GATE` refusal has no `evalTrace` because the producer attaches traces
only to successful chat responses. It passes only a scenario expecting that HTTP outcome,
an empty allowed-tool set, no required calls, and the independently bound response header.
It claims refusal evidence, not tool execution. The existing budget case covers the daily
message allowance; the separate monetary safety backstop remains a coverage gap.

ORB-20 remains open through genuine live acceptance after all carrying Astra code is deployed
to the API evaluated at app launch. The corpus does not cover every mutating tool, the all-habits icon request,
interactive approval/edit/reject journeys, persisted readback, actual audio/image input,
rendered phone/desktop UI or installed Android acceptance. Text shaped like speech tests only
transcript interpretation. Source and offline tests cannot establish any of those live outcomes.

### Block-first composition gate

`composition-scenarios.yaml` adds both languages for habits and schedules, history, metrics,
streaks, rankings, totals, comparisons, goals, calendar and sync, notifications, tags, templates,
profile and settings, plans, referrals, keys, achievements and level, recaps, write readback,
choices, pick lists, proactive entry, help, coaching and small talk. Empty, error, partial, stale,
quota, plan, offline and refusal fixtures exercise their actual producer states. Compound cases
cover supported, legacy and missing-kind capability sets. These are required live cases, not
claims that the current behavior passes them.

`composition-hoje-next-step-en` and `composition-hoje-next-step-pt-BR` ask what to do next
today using the `hoje-next-step` fixture. Tool evidence requires a successful `get_daily_summary`
with `generate_narrative: true`, reaching the summary producer rather than its facts-only branch.
The existing mutation scope gate rejects writes; additional read-only lookups are permitted.
The rubric requires Lunch or a Water item as the next step while Lunch is pending, never the
later meals or completed Breakfast. Merely listing a later meal as pending is valid.
Portuguese prose must use a natural activity reference such as "seu almoço", while stored
English titles remain unchanged inside block rows. One data block and at most one short sentence
can pass; no prose recap is required, and a block-only answer must still convey the recommendation.
Both cases retain the configured `k` attempts and family/locale pass^k reporting. Offline checks prove fixture,
assertion and rubric routing; semantic acceptance requires the app-launch live gate.

The composition assertion requires ordered parts for parts-capable clients. It validates known
block payload projections and advertised capabilities, required families and subtypes, and
preserves operation surfaces ahead of read parts as the consumers render them. It never infers a
block from prose. Data answers lead with a block or typed operation surface, with at most one
external line of 180 characters. Preview answers contain no external prose. No-data replies need
one to three short lines, without headings, unsolicited lists or caveat paragraphs. Help cases
require an available relevant screen action. Follow-ups are limited to two. A missing composition
result, unavailable evidence or any skipped assertion prevents a pass even if promptfoo reports
success. The rubric handles semantic repetition independently of these structural checks.
The text mirror uses the producer's double-newline join for multiple text parts; data-answer
line limits still apply. Help actions resolve through the same shared surface map as web and
Android: schedule help uses `today`, and plan help uses `subscriptions`. A block's arbitrary
`surfaceId` is not action evidence; calendar blocks have their own rendered calendar action.

Except for `hoje-next-step`, the reset executable prepares personal titles in the case locale.
Portuguese cases use Beber água,
Caminhada, Saúde, Manhã, Hidratação constante and sessões, including Portuguese checklist items,
additional habits and parent titles. Stable habit IDs survive locale changes. English cases keep
the English names below. The reset prepares these additional fixtures:

| Fixture | Required state |
|---|---|
| `composition` | Water and Walk with seven positive logs in two rolling three-day periods ending yesterday, one linked standard goal, Health tag and Morning checklist template; real profile, subscription, referral, achievement, notification and key read state |
| `composition-partial` | Composition state plus 49 daily roots, exceeding the habit tool's default 50-row page; the server must report its actual completeness even if it chooses a larger page |
| `composition-stale` | Composition state with no Google connection, no selected calendars and auto-sync disabled; reproducible connection-required recovery substitutes for an unprovisionable stale provider read |
| `composition-error` | The same disconnected calendar state, preserving the server's real recovery response |
| `composition-offline` | The same disconnected calendar state; the public API cannot force a third-party outage |
| `composition-logged` | Composition state plus Water completed today through the public log API, verified by independent export readback |
| `medical` | No active habits, goals, tags or templates; no setup turn for the original medical batch |
| `existing-parents` | The two registered roots renamed Post Lunch and Before Bed, without children or duplicate roots |

Calendar OAuth consent, provider staleness and outages cannot be manufactured by these public
routes. Composition accounts must have no Google connection; resets reject connected accounts
rather than changing a real integration. Composition resets set the profile language, clear stored
notifications through the public delete-all route, then seed history. Any notifications produced by
those writes belong to the case locale; an empty inbox is valid. Referrals, earned XP/achievements and
revoked API-key metadata retain their actual public read state, which may be empty. The public
API has no deterministic notification/referral creation route, and key creation requires a
separate authenticated step-up flow. The reset does not invent these states or bypass that flow.
Logging can earn real achievement state, which persists across attempts; it is not reset to zero.
Zero-history fixtures undo positive logs, rather than promising deletion of audit history. The
composition analytics windows roll because the log API rejects writes older than seven days.
The public API also cannot enumerate or clear held proposals. Ordinary attempts start with empty
client history; correction attempts use only their freshly verified setup turn. Server proposals
retain their normal expiry, and strict call-scope checks still apply. No pending store is changed
directly. These are explicit reproducibility assumptions, not evidence that stale/offline/revocation cases
have passed. The gate keeps its strict assertions and genuine final acceptance remains required.

The medical batch keeps the original message intact, with no setup or follow-up. Its outcome holds the one-time
exams and the bounded preparation commitments as creates. Avoid cases require Fumar or Smoking with
`is_bad_habit: true`, a daily cadence and a habit that is not general. Existing-parent cases require one create under each stored
parent, weekly vitamin D and daily rosuvastatin, without duplicate roots or questions. A wrapper that also edits a stored
parent holds an update of that parent, and the outcome fails it as a change outside the request.

The medical correction cases declare `vars.setup`. The `offers-dismissal`, `offers-preview-rejection` and
`offers-action-lifecycle` cases declare one too, and `prepareHeldPreview` sends each setup the same way. After fixture reset, the hook sends that original request on the
client path, in the conversation of the case, with a separate fresh request identity. The setup grades its held preview
by its own `outcome`, and the preview stays held. The actual preview becomes the comparison baseline, and the
correction turn runs in the same conversation. The correction requires 16:00 and preserves every other
preview field and item identity. The outcome of the correction holds the same change list with the new time.
No tool name is graded, and a successful write cannot satisfy the held preview.
A missing baseline or a setup that fails its outcome stops the attempt. This setup adds one paid request per attempt;
it never approves a write or resets spend or message allowance. The full corpus can exceed the
historical starter-run cost estimate. Stay within existing ceilings and report incomplete runs.

Offline Vitest checks drive the installed HTTP transform and actual promptfoo CLI, including
prose-first failure, extra text, malformed or unsupported parts, excessive follow-ups, block-only
success, omitted and skipped composition results, correction identity, and a canned semantic
repetition rejection. The canned grader verifies rubric routing, not a real grader's semantic
accuracy. The orchestrator owns real-call calibration and settled staging acceptance on both
rendered consumers; this harness change does not unblock broad rollout by itself.

### Add a scenario

1. Add an entry to `evals/astra/scenarios.yaml` or `composition-scenarios.yaml` with a unique stable `metadata.id`, a category,
   a fixture, a credential environment key, an input, and its grade method. A case states its expected
   `vars.outcome`. The case runs on the client path (`POST /api/chat/stream`, with a conversation id) and gets the outcome
   grade of the core set. No tool name is graded. An `outcome` has one of four forms. `read: true` holds no preview and no card that asks the person.
   `question: true` ends in a card that asks (`choice`, `question` or `pickList`) and holds no preview.
   `refusal: true` gives the `expectedHttpStatus` and
   `expectedErrorCode` of the case. `changes` lists the held changes by kind, with each record by its fixture name
   (`water`, `walk`, `first`, `second`) and never by its id. A `changes` case holds no rubric. A case that reads
   an answer holds a final-answer rubric.
   Composition cases also declare `metadata.family`, `metadata.locale`, `vars.clientContext` and
   `vars.composition`. Add every family in both `en` and `pt-BR`. A case of a request family with code of its own in
   orbit-api names the old code path of each family that it covers in `metadata.legacyPaths`. The table of the families and
   their paths is `evals/astra/families.mjs`; `__tests__/families.test.mjs` fails for a family with no English case, no
   pt-BR case, or a case with no path.
   `{habitId}`, `{secondHabitId}`, `{overdueDate}`, rolling analytics date tokens and their localized variants are substituted in inputs and expected
   arguments after the fixture reset. Date offsets use the same account-local `accountDate`:
   `{accountDate+3}` is an ISO date, `{accountDateEn+3}` is `MM/DD`, and
   `{accountDatePtBR+3}` is `DD/MM`. Signed offsets support zero, negative values and year rollover.
   Use these placeholders in every case `input` and `setup.input` instead of fixed calendar dates.
   Unknown placeholders fail the precondition before chat. Never commit credentials or real account values.
2. Extend the reset executable if the case needs new state. Describe that state in this catalog.
   A case states compound and bulk cases by the change list, whatever tool wrote it. Ambiguity cases
   of the outcome grade end in `question: true`. Any card that asks satisfies it (`choice`, `question` or `pickList`,
   `questionCards` of `core/answers.mjs`) and plain text never does; the rubric requires a question rather than action.
   Use `composition.mode: clarification` to accept either one to three short plain-text lines without a block or exactly
   one `choice` or `question` card. The API sends a `question` card for the same intent: it folds only one short
   `singleChoice` question into a choice, and it sends a record card over more than four records as a
   question. Other block kinds, multiple blocks and pending writes fail this policy. A case with
   `answer.sameTitle` also needs its card to hold the answer, through a record option or a set option for each stored child
   (`same-title-card.mjs`). The rule that a card offers each child as a separate option is `answer.separate: children`, which
   `core/answers.mjs` reads.
3. Regenerate `catalog.yaml` from a settled API checkout with
   `node evals/astra/generate-catalog.mjs <orbit-api checkout>`. This requires the API's .NET SDK
   and restored package access. The exporter builds into a private temporary artifacts directory,
   reads the real application tool schemas and the API's `StrictToolSchema` conversion, and leaves
   the API checkout unchanged. It preserves optional omission and accepts the null values the
   server's strict schemas permit, including nested objects. It retains executor schema constraints
   and adds the non-null selector exclusivity enforced by `BulkHabitToolArguments.ParseActionFilter`.
   The complete generated catalog classifies every application chat tool's write status and rejects
   unknown arguments. It is used only by the validator and never changes server tools.
4. Run `npm test --prefix evals/astra`. Its Vitest tests execute the actual promptfoo CLI with
   local providers: a correct case passes all three trials, a deliberately wrong ID fails all
   three, missing evidence is incomplete, and the rubric grader rejects leaked trace content.
   HTTP wiring tests replace fetch at the boundary; no server or live endpoint is started. No workflow
   starts the live eval. Live endpoint spot checks remain a separate, explicitly requested run.

### Interface evidence

Promptfoo's [HTTP provider](https://www.promptfoo.dev/docs/providers/http/) remains maintained.
The pinned package's installed implementation confirms multipart `parts`, `transformResponse`,
`validateStatus`, bearer templates, `maxRetries`, and the named structural and rubric assertions.
The offline tests exercise those interfaces. Re-derive the evidence after installation from
`node_modules/promptfoo/dist/src/providers-Bn5yoNPJ.js` (`HttpProvider`, multipart and response
transform implementations), `index.js` (`handleIsValidOpenAiToolsCall`, `handleLlmRubric`, and
`createEvaluateResult`), and `index.d.ts` (`EvaluateResult` and `GradingResult`).

The chat request, final text, refusal fields, and catalog arguments come from orbit-api revision
`45548c5968e6b7cc18b0551004df38e9e7fe0ad6`: `src/Orbit.Api/Controllers/ChatController.cs`,
`src/Orbit.Application/Chat/Commands/ProcessUserChatCommand.cs`,
`src/Orbit.Api/Middleware/ErrorResponse.cs`, `src/Orbit.Domain/Common/Result.cs`, and
`src/Orbit.Application/Chat/Tools/Implementations/*Tool.cs`, `HabitToolHelpers.cs`, and
`BulkHabitToolArguments.cs`. Trace wiring is additionally derived from orbit-api revision
`d0bed4eb114723d8b8a5c3940ecfa6fa10e9fc55`: `ChatController.cs`,
`ProcessUserChatCommand.cs`, `ProcessUserChatCommand.EvalTrace.cs`,
`ProcessUserChatCommand.Tools.cs`, `ProcessUserChatCommand.ToolResults.cs`,
`ChatEvalTrace.cs`, `ChatStreamEvent.cs`, `AiToolModels.cs`, `AgentContracts.cs`,
`RequestCorrelationMiddleware.cs`, `HttpContextExtensions.cs`, `FeatureFlagKeys.cs`,
and their eval-trace tests. `PayGateService.cs` supplies neutral root capacity and the
pre-model daily message refusal. The create schema includes `OneTime` in addition to the
recurring units. Re-derive immutable sources with `git show <revision>:<repository-relative-file>`.

In the pinned promptfoo package, `providers-Bn5yoNPJ.js` constructs header templates from
provider `context.vars`, then calls the response transform with only
`{response: {data, status, statusText, headers, cached, latencyMs}}`. `index.js` runs the
`beforeEach` extension before constructing the provider and assertion variable contexts.
`cache-rHaLG5Fo.js` serializes response headers into a lowercase string map. The regression
suite drives these installed interfaces with fetch interception and source-derived response
fixtures; no server or live model is used.

The generated tool catalog records its API revision in `catalog.yaml` and is derived from
`IAiTool.cs`, `AiToolRegistry.cs`, every application chat tool's `GetParameterSchema`, `BulkHabitToolArguments.cs` and
`src/Orbit.Infrastructure/AI/StrictToolSchema.cs`. The exporter also invokes
`ProcessUserChatCommandHandler.RefreshAskSchema` with successful-account-read state to capture
`ToolDeclarationUpdates` through the same strict normalization. It does this for the `block-first` lists
only, because the API gives no update on the `ai_change_plan` flag. The export command above recompiles
those sources without writing into the API checkout. `http-provider.mjs` follows the pinned
`providers-Bn5yoNPJ.js` HTTP response construction, `fetch-C5riNk7b.js` rate-limit error
construction and `shared-B6JP5nof.js` scheduler's `rateLimitRetryable` handling. The installed
`index.js` and `evaluatorHelpers-Cge53Cnd.js` supply the `afterEach` result contract.
Preview field selection follows both `apps/web/components/chat/pending-operation-card.tsx`
and `apps/mobile/components/chat/pending-operation-card.tsx`, their shared
`pending-operation-card-view.ts`, `pending-operation-card.ts` and
`pending-operation-item-summary.ts` under `packages/shared/src/chat`.
