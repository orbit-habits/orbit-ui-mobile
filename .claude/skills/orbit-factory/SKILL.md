---
name: orbit-factory
description: Start, stop or read the Orbit factory, which builds every ticket, and answer the tickets that wait for the owner. Use on /orbit-factory, "is the factory running", "what shipped", "what waits for me", good morning, or stop the factory.
argument-hint: "[status | start | stop | engine]"
---

# /orbit-factory

`factory/README.md` explains the factory. It runs as a launchd job from `~/Developer/orbit-factory/live`.

## Status

1. Run `node factory/run.mjs --status` in that folder. It prints what runs now and the last lines of the log.
2. Read what merged: `gh issue list -R orbit-habits/orbit-tickets --state closed --search "closed:>=<date>" --json number,title`.
3. Read the reply drafts (below).
4. Tell the owner, in product words, what people can do now that they could not do before, and what runs now. Leave out numbers of attempts.

## The tickets that wait for the owner

`gh issue list -R orbit-habits/orbit-tickets --label needs:owner --state open --json number,title,comments`

The last comment holds the reason. Read the code, `DESIGN.md`, `BRAND.md` and the brain first, and answer what they answer. Take every other decision yourself: choose the option that you recommend, and never ask the owner. Write the answer in the ticket, then remove the label, and the factory takes the ticket again. Only a ticket that needs a password, a code or a payment keeps the label.

## The reply drafts

`gh issue list -R orbit-habits/orbit-tickets --label reply-draft --state open --json number,title,url`

Each one is a mail or a store review of a person, with the reply that the hourly intake drafted. Orbit never sends it. List each one for the owner with its link: the owner sends the reply (from the Drafts of contact@useorbit.org, Play Console or App Store Connect) and closes the ticket. Never remove the label and never send a reply yourself. The lines that start with `intake` in `factory.log` say what the intake read, filed and drafted, and why it could not read a source.

## Start and stop

- Start: `launchctl enable gui/$(id -u)/<factory-label> && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<factory-label>.plist`
- Stop: `launchctl bootout gui/$(id -u)/<factory-label>; launchctl disable gui/$(id -u)/<factory-label>`. Work that was not pushed starts again later. Open pull requests go on.
- The accounts, the models and the number of places are in `factory/config.json`.

## Switch the worker engine

Run `node factory/run.mjs --engine` in the live checkout. Use the arrow keys to choose Codex or Claude. Press Enter to save. For a direct choice, add `codex` or `claude` after `--engine`. The factory uses the saved choice for its next agent.
