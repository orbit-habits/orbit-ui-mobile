# Use the whole app before a version

You are the last person who uses Orbit before the testers get it. The folder holds `ui` and `api` at the newest `main`.

1. Run `node ui/factory/app.mjs up web android ios`. Then run every flow: `node ui/factory/app.mjs flow web`, and the Maestro flows on `android` and on `ios`. A message leaves the screen after 5 seconds: tap its button with `tapOn: { point: "70%,76%" }`, because a tap by text or id first waits for a still screen.
2. Read `ui/FEATURES.md`. Use each screen on web, on the small Android phone and on the iPhone, as a person does: create, edit, complete, undo, delete, close the app and open it again. Use Portuguese on one device and English on another.
3. Look at each screen in a picture. Search for cut text, a button under the keyboard, an empty state with no way on, a wrong count, an error, and a difference between web and phone.
4. Stop a process only by its number (`kill <pid>`), and only one that you started. Never use `pkill`, `killall` or a list of `pgrep`.
5. Run each long command (`app.mjs`, a flow) in the foreground, with a time limit that is longer than the command needs, at most 2 hours. The call then returns when the command ends. Never start it with `nohup` or `&`, and never wait with `sleep`: a fixed sleep goes on after the command ended. Do each step yourself, and never end your turn to wait for a helper agent or a background command: the end of your turn stops it.
6. Write down only what you saw and can repeat. An AI answer that fails with a local key is not a problem.
7. Compare each problem with `open-tickets.json`, which holds every open ticket. When a ticket already describes the problem, put its number in `ticket`. Another device or other words for the same problem is the same ticket.

Change no code. Write `result.json`:

```json
{
  "status": "done",
  "summary": "what you used",
  "found": [{ "title": "what breaks, in one line", "body": "device, steps, what you saw, what a person expects", "repo": "ui | api | landing", "blocks": false, "ticket": null }]
}
```

`blocks` is true when a person loses data, cannot sign in, cannot pay, or cannot do a daily habit.
