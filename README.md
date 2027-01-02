# Orbit

Orbit is an AI that tracks habits. It shows what matters today and keeps the momentum for tomorrow.

The product has habits, streaks, goals, reminders, an AI chat, daily summaries and calendar context. It runs on web, Android, iPhone, iPad, macOS and Windows.

## This repository

| Workspace | Purpose | Main tech |
| --- | --- | --- |
| `apps/web` | Browser app | Next.js 16, React 19 |
| `apps/mobile` | Android, iPhone and iPad app | Expo 58, React Native 0.88 |
| `apps/desktop` | macOS and Windows shell around the web app (see [apps/desktop/README.md](apps/desktop/README.md)) | Tauri 2 |
| `packages/shared` | Types, API paths, texts, rules and theme tokens | TypeScript, Zod |
| `packages/scene` | 3D scene engine | Three.js |

The API is in `orbit-api`. The landing page is in `orbit-landing-page`.

## Run it

Install Node.js 20 or newer and npm 11, then run `npm install`.

```bash
node factory/app.mjs up web
node factory/app.mjs up web android ios
node factory/app.mjs down
```

The command starts the app with its own API and database. Add `android` and `ios` for the phones. `AGENTS.md` lists the other commands.

## Environment

- `API_BASE`: the API address of the web app. The default is `http://localhost:5000`.
- `EXPO_PUBLIC_API_BASE`: the API address of the phone app. A production build needs it.
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`: the key for web push.

## Delivery

`factory/README.md` explains how the factory delivers each ticket of `orbit-habits/orbit-tickets`.

## Documents

- `AGENTS.md`: the commands and the facts that an AI agent needs.
- `DESIGN.md`: the design canon. `BRAND.md`: the brand and the copy rules. `FEATURES.md`: what the product does.
- `apps/web/README.md`, `apps/mobile/README.md` and `apps/desktop/README.md`: the traps of each platform.
