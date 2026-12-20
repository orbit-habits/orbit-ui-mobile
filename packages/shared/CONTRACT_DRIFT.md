# Contract drift

The whole-tree blocking `Contract Drift` steps in `.github/workflows/guards.yml`
regenerate `src/types/__generated__/api.generated.ts` from the full producer SHA
in `api.spec.commit` and the optional `api.spec.selection.json` beside it.
The pin, selection and output form one atomic contract snapshot. Later API
merges cannot change an existing UI pull request's immutable input.

The selector contains exactly two strings, for example:

```json
{"id":"orbit-http-v1-r2","httpVersion":"1.0"}
```

The resolver reads `src/Orbit.Api/OpenApi/artifacts.json` at the pinned commit,
validates its complete descriptors and resolves that exact identity to its
canonical repository path. HTTP version, revision, document title and path must
agree. Invalid metadata, an unpublished identity, missing documents, network or
parse failures stop generation. An explicit selection never falls back.

Absence of the selector retains the historical SHA-only meaning:
`src/Orbit.Api/openapi.json`, HTTP v1 legacy. No catalog is required for these
older producers. Removing a selector is a deliberate legacy selection and must
regenerate the matching legacy snapshot in the same change.

The selected corrected v1 document describes the existing HTTP v1 API. Choosing
its documentation revision does not change web HTTP v2 headers, Android's default
HTTP v1 transport, enum writes, reminders or queue formats. Generated Zod remains
a diff target, excluded from runtime barrels, type checks, lint and Sonar
analysis. Workspace Vitest coverage includes generated schemas imported by tests.
Handwritten schemas remain the runtime contract. Review consumed discrepancies
separately under the append-only and deploy-API-first rules in `AGENTS.md`.

## Negotiated habit ranking contract

The handwritten `habitRankingCardSchema` and `habitRankingResponseSchema` consume the deployed
ranking producer from API change #1615. The block is append-only and negotiated through
`supportsParts` and `partKinds`; clients lacking `habitRanking` continue on the legacy path.
The signed query token and revision stay with their answer. Paging appends the producer's ranks;
refresh passes that token with no relative period or replacement filters.

The immutable generated snapshot can predate this producer. Its absence there does not authorize
hand-editing generated output or moving the pin independently. Producer records, the card builder,
controller and all four published OpenAPI documents establish the handwritten addition. A routine
rebaseline adopts the newer pin and generated output together. The negotiated ranking contract test
checks the handwritten boundary separately from the older pinned block inventory.

Deploy the API first and complete live ranking evaluation before client activation. To disable new
emission, remove its advertised kind while retaining historical parsing and rendering. Rollback
does not raise the supported-version floor.

## Regenerating locally

From the repository root:

```sh
npm run generate:zod -w @orbit/shared
node packages/shared/scripts/generate-contract.mjs --check
```

To adopt a producer, update `api.spec.commit` with its full lowercase
40-character SHA, choose its published identity and HTTP version in
`api.spec.selection.json`, then regenerate. Commit all source metadata and output
together. API deployment acceptance is required before adoption ships;
generation proves reproducibility, not deployment.

Generation stages output before replacing the snapshot, so fetch, validation and
Orval failures preserve the prior committed files. `--check` regenerates into a
temporary directory and rejects stale bytes without rewriting the snapshot.
Orval is pinned at `8.46.0`, Zod output at version `4`, and LF is enforced by
`.gitattributes`. Direct `npx --yes orval@8.46.0 --config ./orval.config.ts` from
`packages/shared` uses the same resolver and immutable default.
Corrected revisions retain the title and HTTP version in a compact generated
header; the producer description remains in the immutable document. Legacy
documents keep Orval's existing header format.

For investigation only, that direct Orval command accepts `ORBIT_OPENAPI_SPEC`
as an absolute local document path. The committed selector and catalog still
validate, and the local document must match their identity and HTTP version.
URLs and external document references are rejected. The normal generator and
blocking check reject this override entirely; investigation output cannot
replace committed-pin reproducibility.

## Rebaseline pull requests

`.github/workflows/contract-rebaseline.yml` runs every six hours in one job. It
generates the contract from API `main` with the selection on UI `main`. A move of
the pin alone opens no pull request and changes no open one. The job compares the
output and the selection with the open `chore/contract-snapshot` branch, or with
`main` when no such branch exists. When the output and the selection equal
`main`, the job puts back the pin of `main`. Then a stale routine branch resets
to `main` and no pull request opens. The pin moves with the next change to the
output or the selection. A selected revision that the producer does not hold
fails the run.

The job mints the write token after the install and the generator run, and the
checkout keeps no credential. `peter-evans/create-pull-request` then commits the
three generated files to `chore/contract-snapshot` and opens or updates one pull
request. The job needs the repository variable `CONTRACT_REBASELINE_APP_ID` and
the secret `CONTRACT_REBASELINE_APP_PRIVATE_KEY` of an App on the UI repository.

Review the generated diff and the pin before you merge. Change a hand-written
schema only when the consumed contract changed.

## Dependency pins that keep Orval runnable

Root development dependencies retain `ajv@^8.20.0` for Orval's parser and
`ajv-draft-04`, and `commander@~15.0.0` for its CLI. ESLint retains nested `ajv@6`
and Expo autolinking retains nested `commander@7`.

## Focused read activation

The optional `read` metadata, dated habits, history rows, period metrics, `periodTotal` and
`periodComparison` consume #1616's API contracts. The signed `refreshToken` and `nextCursor`
are opaque: clients send them to `POST /api/chat/reads/refresh` with their carrying context.
Refresh replaces the original query snapshot. Paging requires the same query id, kind, family
and revision. No relative-date recap query substitutes for a saved period.

Deploy the API contract before a carrying client advertises the new kinds, dated habit lists
and history. Existing history without metadata continues to parse using optional defaults.
No supported-version floor changes. Remove new-kind advertisement or roll back the carrying
client to disable new period kinds; retain optional historical fields. The generated snapshot
pin remains independent of these handwritten runtime schemas and is adopted atomically by the
normal contract rebaseline workflow. Source schema evidence belongs in the implementation PR.

## Dated habit read compatibility

The handwritten habit-list schema accepts `today`, `all` and `date` scopes. Dated query
results carry their resolved ISO date through chat parsing and signed refresh parsing before
rendering on web and Android. Producer evidence is `QueryHabitsTool.cs:95-103` and
`HabitListCard.cs:7-19` at API commit `316877abe6dfe7aa978a0d086ca5eb3295851719`.
This append-only acceptance retains historical `today` and `all` payloads and does not
change the generated contract pin or the supported client version floor.

## Astra answer composition

The append-only `supportsFollowUpContext` capability and optional `followUpContext` entries come
from the composition producer in API pull request #853. Runtime schemas validate label, complete
question, optional context, target and query identity before either renderer consumes them.
Legacy `followUps` strings remain accepted; only short untruncated labels become optional pills.
Malformed optional context cannot discard the final answer. Negotiated parts become authoritative
after boundary validation; a fully rejected sequence retains readable legacy recovery.

Both stream consumers withhold provisional prose, preserve block-only completion and keep errors
visible. Query identities and absolute scopes remain in assistant history for contextual follow-ups;
refresh tokens stay out of that serialization. #26 owns bilingual real-pipeline composition
assertions and the instructions in evals/astra/README.md. Production activation follows the current
`main` release workflow and the independently controlled API composition flag.

## Proactive answer parts

The proactive response accepts optional nullable `parts` using the existing chat part boundary.
Both current-item requests send the shared parts-capable chat context as the JSON `clientContext`
query parameter. Valid parts lead the conversation entry without repeating the saved notification
text. Absent or rejected parts retain legacy content. Opened, acted and status reporting retain
their existing owners. Signed read tokens and absolute scopes stay with the block and use the
existing refresh path; saved notification facts never stand in for read results.

The snapshot pins the deployed producer with catalog identity `orbit-http-v1-r2` and HTTP version
`1.0`. Pin and generated output move together. Removing capability advertisement disables new
emission while retaining historical parsing. The API deploys first; the independent #26 bilingual
composition gate remains required before broad rollout through the `main` release workflows.

## Apple billing and sign-in

The optional nullable `billingProvider` accepts `stripe`, `play` and `app_store` on profile and
subscription status. Existing source enums retain their values. Provider presentation resolves
`billingProvider ?? source` (or `subscriptionSource` for profile), preserving older API responses.
Apple requests follow the deployed native, start, handoff and subscription verification contracts.
Apple configuration and TestFlight acceptance remain rollout prerequisites.

## Negotiated gamification contract

The handwritten `gamificationCardSchema` follows `PostApiChatGamificationRefreshResponse` in
the pinned generated snapshot. Nullable profile, achievement catalogue and streak sections keep
the producer's selected sources distinct. The carrying client advertises `gamification` only
alongside paired renderers. Previous clients and persisted replies retain their existing behavior.
The API must deploy first; removing the kind from advertisement disables new delivery without
raising the supported-version floor.

`gamificationReadBlockResponseSchema` validates the dedicated authenticated refresh response.
The generic read-refresh union remains unchanged because that route rejects gamification tokens.
Both adapters send only the original token and carrying client context, preserve query identity,
and accept a new revision without substituting a live profile query. No paging request exists.
Generated-schema tests verify the three selected-source shapes and empty catalogue against the
pinned producer before exercising SSE assembly and stored-history parsing.
