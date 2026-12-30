# First session funnel

Use only `first_session_v2` with `version = 2`. Group by anonymous `distinct_id` and sort by `sequence`. Arrival order can differ.
Each count below uses distinct attempts. An attempt starts on the first eligible anonymous visit per browser profile or app installation after the update.
It ends at a final save decision, sign-out, opt-out or 30 minutes. This window allows a return from a provider and several retries.

| Measure | Numerator | Denominator |
| --- | --- | --- |
| Plan preparation | `draft_ready` | `first_open` |
| Sign-in reach | `screen_visible` | `first_open` |
| Choice by provider | `provider_selected` for that provider after the screen | `screen_visible` |
| Challenge outcome | `challenge_result` for that provider and result after a choice | Attempts that chose that provider |
| Sign-in conversion | `auth_success` after the screen | `screen_visible` |
| Save coverage | `save_result` | `auth_success` |
| Plan recovery | `draft_restored` with `saved` | Authenticated attempts with a draft, excluding known existing accounts |
| Local resume | `draft_restored` with `resume` | `draft_ready` |

Require the denominator event before the numerator. Report missing steps separately. Count retries by event within each attempt.
A person can try several providers or receive several results. These rates can overlap. Use the first choice for exclusive shares.
An email link can bypass the choice screen. A result without a matching choice stays outside that provider rate.
The choice screen offers several methods. The methods are `magic_code`, `google` and `apple`.

A challenge can succeed before the app commits the account. Results include `cancelled`, `expired`, `timeout`, `rejected`, `network`, `duplicate` and `failed`.
A missing or spent link can return the same expiry code as an old link. An exit without a callback has no inferred result.
A lost connection can also prevent delivery of the network error itself.
A completed profile gives `existing_account`. The account age remains unknown.
An incomplete profile without pending answers gives `no_draft`. An idempotent apply that changes nothing gives `duplicate`.
Only a positive apply result for a draft counts as saved. A resume means the app read a prior local draft again.

## Coverage and privacy

The event carries the build, platform, initial locale and an elapsed bucket. The boundaries are 10 seconds, 1 minute and 5 minutes.
An unavailable build gives `unknown`. Compare clients within the same version and platform.
The anonymous path checks the device preference on each transition and before dispatch. It sends no account identifier and creates no person profile.
Never join this count to the signed-in cohort. Use the separate account reports for retention.
The local record holds a random attempt name, start time, sequence, locale and progress flags.
The next check after expiry replaces the record with a completion mark. An opt-out stops the count.
Storage resets can start a new count. A different device cannot resume the attempt.
Old clients, unavailable storage, a missing project key, blockers, network loss and process exits reduce coverage.
Provider redirects wait for local dispatch only. A browser lock request expires after one second.
Sign-in never waits for event delivery. A failed event cannot cause a plan retry. It never replays an event after opt-in.

## Local evidence and rollback

- The web flow `onboarding-first-steps.spec.ts` checks both languages. It checks a reload, a wrong code, a retry, the saved habit and the first log.
- The same flow checks the Google choice, a local cancellation callback and an expired email link. It uses no live provider credentials.
- The phone flow `first-session.yaml` checks the email choice, challenge, sign-in and existing account on Android and iOS.
- The shared test `first-session.test.ts` checks duplicate completion, failed saves, resume, error classes and opt-out.

The local receiver saw these sequences. They omit attempt IDs and all inputs.

| Case | Ordered stages and results |
| --- | --- |
| Web retry and local resume | first_open, draft_ready, screen_visible, draft_restored (resume), provider_selected (magic_code), challenge_result (rejected), challenge_result (success), auth_success, save_result (success), draft_restored (saved) |
| Web cancellation and expired link | first_open, screen_visible, provider_selected (google), challenge_result (cancelled), provider_selected (magic_code), challenge_result (expired) |
| Phone with an existing plan | first_open, screen_visible, provider_selected (magic_code), challenge_result (success), auth_success, save_result (existing_account) |

A duplicate callback can report a duplicate while a save remains pending. After a terminal save the client ignores later callbacks.
The browser uses Web Locks where available. Older browsers serialize events within one tab only.
For a gap, keep the affected attempts separate. Use the original `pre_account_opened`, `pre_account_step_viewed` and `pre_account_finished` charts for historical comparisons.
The historical counts of 160 opens, 102 screen views and 34 matching completions cannot establish the email share.
To roll back, revert the UI commit and rebuild the affected clients. Exclude version 2 from reports during rollout.
The old clients ignore the separate local record. No API, database or plan repair is necessary.
