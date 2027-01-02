# Orbit

`apps/web` (Next.js), `apps/mobile` (Expo, Android and iPhone), `apps/desktop` (Tauri shell of the web app) and the code that they share, `packages/shared`. The API is the repository `orbit-api`. The site is `orbit-landing-page`.

## Commands

- Start the app with its own API and database: `node factory/app.mjs up web`. Add `android` and `ios` for the phones. `down` stops it. `ORBIT_SLOT` (0 to 9) gives each copy its own ports and database.
- After an API edit: `node factory/app.mjs stop api`, then `up` again.
- One flow: `node factory/app.mjs flow web <file>`, or `flow android`, or `flow ios`. A flow uses the real screen, API and database.
- The tests of one change: `npx vitest related <files>` in the workspace. CI runs the complete suites.

## Facts

- Web and phone do the same thing, so a change lands on both. Each text has a key in `packages/shared/src/i18n/en.json` and `pt-BR.json`.
- Before a visible change, read `Information architecture`, `Bans` and the section of your screen in `DESIGN.md`. They win over the drawings that `design/canvas/README.md` lists.
- `BRAND.md` has the words of the product. `FEATURES.md` lists what it does.
- `README.md` in `apps/web`, `apps/mobile` and `apps/desktop` holds the traps of that platform. Read it before you change that app.
- Old phone apps stay installed, so an API shape only grows. A new API path starts in `packages/shared/src/api/endpoints.ts`.
- A branch starts with `feature/`, `fix/` or `chore/`. A pull request ends with `Tracks orbit-habits/orbit-tickets#<n>`.
