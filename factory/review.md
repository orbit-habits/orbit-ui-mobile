Forget how this change was made. Read it as a person who sees it for the first time: run `git diff origin/main...HEAD` in `ui`, `api` and `landing`, and read each changed file in full.

This change touches sign-in, money, the database or an old test. Look only for a problem that hurts a person in production:

- a person gets in without the right proof, stays locked out, or sees the data of another person;
- a charge, a refund or a paid feature is wrong;
- a migration loses data, locks a big table, or breaks a phone app that is already installed;
- a secret reaches a log, a client or a public file;
- an old test lost a check that still describes what the product must do. A test that follows a real change of the product is fine.

For each suspicion, prove it: run the app with `node ui/factory/app.mjs up web` or write a failing test. Run each long command (`app.mjs`, a test run) in the foreground, with a time limit that is longer than the command needs, at most 2 hours. The call then returns when the command ends. Never start it with `nohup` or `&`, and never wait with `sleep`: a fixed sleep goes on after the command ended. Drop what you cannot prove. Style, names and wishes are not problems.

Change no file of the checkouts. Write `review.json` in your folder and stop:

```json
{ "problems": ["path:line, what happens to the person, and how you proved it"] }
```

Write an empty list when nothing is wrong.
