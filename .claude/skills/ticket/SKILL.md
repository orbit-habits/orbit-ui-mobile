---
name: ticket
description: Turn an idea, a bug, a chore or a list of problems into tickets that the factory builds. Use for each new request that changes Orbit. It researches, asks only product questions, and writes no code.
argument-hint: "<a bug, an idea, a chore, a feature or a list of problems>"
---

# /ticket: a request in, tickets out

The factory gives one ticket to one agent. The agent reads only the ticket and the code, so the ticket must stand alone.

## Find the best way first

1. For a bug, make it happen in the local app: `node factory/app.mjs up web android ios`. Keep the steps. A bug that you cannot repeat gets the evidence that you have, such as the Sentry link.
2. For a new behavior, find a real product that already does it, and read how. Write the link in the ticket.
3. Search the board: `gh issue list -R orbit-habits/orbit-tickets --state all --search "<words>"`. Add to an open ticket that covers the same cause.
4. Ask the owner only about the product, the text, a price or the brand. Ask with a recommendation.

## Write the ticket

- The title says what a person can do or see when it is done, in plain words, under 100 characters.
- The body has these parts: the problem and the words of the owner, what a person does and sees after the change, what stays as it is, the links and the facts that the agent needs, and the paths where you saw the cause.
- One ticket is one behavior, with every repository that it needs. The same agent changes the API, the web app and the phone app.
- Split by cause, not by symptom or by repository. Work that needs another ticket first has the line `Blocked by #<number>`.
- A ticket that retires a name, a tool or a vendor says that its pull request adds the name to `tools/retired-names.json`.

Labels: `Bug`, `Feature` or `Improvement`, and `repo:ui`, `repo:api` or `repo:landing` for the main place. `priority:first` goes to what the owner puts first. `needs:owner` means that only the owner can take the next step, and the factory skips the ticket.

Show the split to the owner for a new feature. File a bug or a direct order at once:

`gh issue create -R orbit-habits/orbit-tickets --title "<title>" --body-file <file> --label <label>`
