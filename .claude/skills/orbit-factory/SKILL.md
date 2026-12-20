---
name: orbit-factory
description: Start, stop or read the Orbit factory, which builds every ticket, and answer the tickets that wait for the owner. Use on /orbit-factory, "is the factory running", "what shipped", "what waits for me", good morning, or stop the factory.
argument-hint: "[status | start | stop]"
---

# /orbit-factory

`factory/README.md` explains the factory. It runs as the launchd job `com.thomas.orbit-factory` from `~/Developer/orbit-factory/live`.

## Status

1. Run `node factory/run.mjs --status` in that folder. It prints what runs now and the last lines of the log.
2. Read what merged: `gh issue list -R thomasluizon/orbit-tickets --state closed --search "closed:>=<date>" --json number,title`.
3. Tell the owner, in product words, what people can do now that they could not do before, and what runs now. Leave out numbers of attempts.

## The tickets that wait for the owner

`gh issue list -R thomasluizon/orbit-tickets --label needs:owner --state open --json number,title,comments`

The last comment holds the reason. Read the code, `DESIGN.md`, `design/decisions.md`, `BRAND.md` and the brain first, and answer what they answer. Take the engineering decisions yourself. Ask the owner the rest in one batch, each with a recommendation. Write the answer in the ticket, then remove the label, and the factory takes the ticket again.

## Start and stop

- Start: `launchctl enable gui/$(id -u)/com.thomas.orbit-factory && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.thomas.orbit-factory.plist`
- Stop: `launchctl bootout gui/$(id -u)/com.thomas.orbit-factory; launchctl disable gui/$(id -u)/com.thomas.orbit-factory`. Work that was not pushed starts again later. Open pull requests go on.
- The accounts, the models and the number of places are in `factory/config.json`.
