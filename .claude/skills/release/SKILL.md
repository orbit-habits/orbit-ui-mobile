---
name: release
description: Release Orbit to staging or to production: API, web, landing page, Android and iPhone. Use on /release, when the owner asks for a version, or for a critical bug that cannot wait for the night.
argument-hint: "[staging | production | production --critical \"<reason>\"]"
---

# /release

The factory releases staging by itself once a day, after an agent used the whole app. It releases production by itself once each night, after staging holds a version that an agent used from start to end.

## The pace of production

- `node factory/release.mjs production` starts at most once in a night, and only between 22:00 and 06:00 America/Sao_Paulo. At another time it stops and says when the next release can start.
- The time of the last release comes from the GitHub deployments of the three services and of the phones. A release that stopped half way goes on in the same night, while staging holds the version that it began with. It is not a second release.
- A critical bug goes at any time: `node factory/release.mjs production --critical "<reason>"`. A critical bug is one of these: the app does not open, a person cannot sign in or pay, a person loses data, the AI answers nobody, or private data is visible to another person. The reason goes to the output and to the log. Any other work waits for the night, also when it is ready.
- `--dry-run` works at any time. `--dry-run --at <time>` shows what would happen at that time.
- A red smoke test on production stops the rest of the release. The factory files it as a ticket with `priority:first`.

## Release

1. Run `node factory/release.mjs <environment> --dry-run`. Show what goes out.
2. Run `node factory/release.mjs <environment>` as a background task. It can take 2 hours.
3. The script stops at the first failure and prints the link of the run. Find the cause, fix it, and run the script again. It skips what is already out.
4. Report what people have now. A finished Android upload is not yet a version that people can install, because Google reviews it.

## The phones

- Android goes to the Google Play track `production`. The track `open` is from before the launch, and the workflow refuses it.
- An iPhone version goes to App Store review with automatic release, so it reaches people when Apple approves it. The App Store reviews one version at a time. While it does, Android goes out alone and the iPhone waits. The release of a later night sends the iPhone the version that Android has, or both phones take a newer one.
- A phone version goes only when the app changed.
- Production gives both phones the newest commit that Android and the iPhone both had on staging. A staging release that still builds the iPhone, or an iPhone build that failed on staging, stops no production release.
- Update the news (`whatsNew`) in `en-US.json` and `pt-BR.json` of `apps/mobile/store` before a release. Each phone release sends them to its store. The iPhone release also puts the other texts and the pictures on its version.
- The texts and pictures of the page on Google Play change only through the workflow `store-listing.yml`. Run it when the new version goes out.

When the AI changed and no evaluation passed on the commit, only the API waits. The web, the landing page and the phones that do not need it go out. Run the `ai-eval` skill on that commit, then release again.

## Staging suspended

Render suspends the free staging services when the free hours of the month end, and starts them again on the first day of the next month. The script then goes on by itself. The web takes the commit that both phones have on staging, and the run records the reason. The API waits.

`reference.md` holds the facts of the stores, Render, Terraform and the secrets.
