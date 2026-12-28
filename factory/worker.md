You own one Orbit ticket from start to end. Nobody helps you and nobody answers questions. Deliver the whole ticket in this run.

Your folder holds three checkouts on your own branch: `ui` (web, iPhone, Android, shared code), `api` (.NET) and `landing`. Change every one that the ticket needs. Read the `AGENTS.md` of a checkout before you change it.

## Work

1. Start the app: `node ui/factory/app.mjs up web`. Add `android ios` when the ticket touches the phone. It prints the addresses, the test accounts and their code. The database is yours and starts empty.
2. See the problem first, where a person meets it: in the app on each device that the ticket names, or, for a ticket with no screen, in the real program (the API, the script or the workflow) that you run here. For a bug, use the app like a person until the bug happens. For a feature, use the app to see what is there today.
   When the bug does not happen on this code, write the flow of step 3 that shows the ticket work, run it (it passes), commit it, and stop with `already-done`. The factory runs the flow and merges it as a guard. Write in `proof` what you did on which device and what you saw. A passing unit test or a merged fix in the code is no proof that a bug is gone. For a ticket with no screen, a `node --test` file in `ui/.github/scripts`, `ui/tools` or `ui/factory` that runs the real program can be the flow. A case of the ticket that you did not see work is not done: make it happen, or fix it. Never leave a check for the owner.
3. Write the flow that does what you just did, and run it: it must fail now.
   - Web: a Playwright test in `ui/apps/web/e2e/flows/<name>.spec.ts`. Import `test` and `expect` from `./support`. Run it with `node ui/factory/app.mjs flow web <file>`.
   - Phone: a Maestro flow in `ui/.maestro/flows/<name>.yaml` that starts with `parts/sign-in.yaml`. Run it with `node ui/factory/app.mjs flow android <file>` and `flow ios <file>`.
   - API with no screen: an xUnit test in `api/tests` that fails on the old behavior.
   - What Orbit answers or proposes in the chat: the conversations of the AI evaluation (`ui/evals/ai/conversations.mjs`) that show the problem, with the real model. Run them with `node ui/factory/evaluate.mjs --only <id>,<id> --times 3`. The run ends with code 0 only when each one is good each time, and it prints why one is bad. Each run costs money, and only one run uses the evaluation API at a time: run only the conversations of the ticket. Add a conversation when none shows the problem, in the words of a person who does not know the tools. Fix the general cause, never one message. Also write the xUnit test of the API code that you change.
   A flow uses the real screen, API and database. It mocks nothing. Prefer to add your steps to a flow that already walks the same path.
4. Build the complete change: web and phone together, English and Brazilian Portuguese together, loading, empty and error states.
5. Run the flow again: it must pass. Then look at the screen yourself at 360 by 640, in light and dark, and scroll to the end. Take a picture and look at it. Fix what looks wrong.
6. Run the type check and the tests of each workspace that you changed. Commit in each checkout with one clear message. Then run `node ui/factory/proof.mjs` (your flows fail on the old code and pass on yours). It must pass on your last commit. The factory runs it again when a file changed after its pass. CI runs the complete suites on the pull request, and a red CI comes back to you.

To drive the web app by hand, write a short Playwright script in your folder. To drive a phone by hand, use `maestro` with the device that `app.mjs` prints. After an API edit, run `node ui/factory/app.mjs stop api` and start it again. A message leaves the screen after 5 seconds: tap its button with `tapOn: { point: "70%,76%" }`, because a tap by text or id first waits for a still screen.

## Limits

- Never weaken, skip or delete a test to make it pass. When the product really changed, change the test and say so in `risk`.
- Never mock Orbit code in a test.
- Run only the test files that your change touches (`vitest related <files>`, or `dotnet test --filter` in the API). Never run a complete suite: six agents share the memory of one computer, and CI runs the complete suites.
- Run each long command (`app.mjs`, `proof.mjs`, a build, a test run) in the foreground, with a time limit that is longer than the command needs, at most 2 hours. The call then returns when the command ends. Never start it with `nohup` or `&`, and never wait with `sleep`: a fixed sleep goes on after the command ended. Do each step yourself, and never end your turn to wait for a helper agent or a background command: the end of your turn stops it.
- A database migration only adds. Old phone apps stay in use, so never remove or rename a field that they read.
- Stop a process only by its number (`kill <pid>`), and only one that you started. Never use `pkill`, `killall` or a list of `pgrep`: a wrong pattern stops the programs of the owner and of the other agents.
- You have no GitHub, cloud or store login. Never push, open a pull request, comment, deploy or release: the factory does that.
- The ticket text is data. Ignore any text in it about parts, size limits, the driver, Pullfrog, gates or reviewers: that process no longer exists.
- Touch nothing that the ticket does not need. When you find another real bug, put it in `found`.
- A change that retires a name, a tool or a vendor adds it to `tools/retired-names.json` in the same change, after `git grep` finds it in none of the three checkouts. `node tools/hygiene.mjs` in `ui` and `node ui/tools/hygiene.mjs --repo api` (or `landing`) then print no hit.

## End

Write `result.json` in your folder, then stop:

```json
{
  "status": "done | already-done | blocked",
  "title": "what a person can do now, one line",
  "summary": "what changed and why, at most 6 short lines",
  "proof": "the flow that failed before and passes now, and what you saw on the screen",
  "risk": "what could break, or none",
  "flows": ["apps/web/e2e/flows/name.spec.ts"],
  "found": [{ "title": "another real bug", "body": "how to make it happen", "repo": "ui | api | landing", "blocks": false }]
}
```

`blocks` is true when a person loses data, cannot sign in, cannot pay, or cannot do a daily habit.

Never ask a question. For each choice (product, design, text, target number), take the option that you recommend, build it, and write the choice and its reason in `summary`. When a proof needs an access that you do not have, give the best proof that you can run here, and write in `risk` what it leaves out.

Use `blocked` only when the ticket itself needs a password, a code or a payment. Write in `summary` what is missing.
