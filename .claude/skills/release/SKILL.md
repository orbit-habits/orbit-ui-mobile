---
name: release
description: Release Orbit to staging or to production: API, web, landing page, Android and iPhone. Use on /release or when the owner asks for a version. Production runs only with the owner present.
argument-hint: "[staging | production]"
---

# /release

The factory releases staging by itself once a day, after an agent used the whole app.

## The pace of production

- Production gets at most one release a day. Start it at night, between 22:00 and 06:00 America/Sao_Paulo.
- Only a critical bug goes out at another time: the app does not open, a person cannot sign in or pay, a person loses data, the AI answers nobody, or private data is visible to another person.
- All other work waits for the release of the night, also when it is ready.

## Release

1. Run `node factory/release.mjs <environment> --dry-run`. Show what goes out.
2. For production, the owner says yes in this session. Then run `node factory/release.mjs production` as a background task. It can take 2 hours.
3. The script stops at the first failure and prints the link of the run. Find the cause, fix it, and run the script again. It skips what is already out.
4. Report what people have now. A finished Android upload is not yet a version that people can install, because Google reviews it.

Never use the Android track `production` and never submit to the App Store. Those two are the public launch, and only the owner orders it.

When the script says that the AI changed, run the `ai-eval` skill on staging first.

`reference.md` holds the facts of the stores, Render, Terraform and the secrets.
