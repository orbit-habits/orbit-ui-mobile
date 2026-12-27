# Orbit

Orbit is an AI that tracks habits. This repository holds its apps: `apps/web` (Next.js), `apps/mobile` (Expo, Android and iPhone), `apps/desktop` (Tauri shell of the web app), `packages/shared` (types, texts, rules and tokens) and `packages/scene` (3D scene engine). The API is `orbit-api`. The site is `orbit-landing-page`.

## Run it

| Need | Command |
|---|---|
| The app with its own API and database | `node factory/app.mjs up web`, plus `android` and `ios` for the phones |
| One flow | `node factory/app.mjs flow web apps/web/e2e/flows/<name>.spec.ts`, or `flow android .maestro/flows/<name>.yaml`, or `flow ios ...` |
| The tests of one change | `npx vitest related <files>` in the workspace. CI runs the complete suites on the pull request, before the merge |
| The proof: the flows fail on the old code and pass on the new code | `node factory/proof.mjs` |
| Stop it and drop the database | `node factory/app.mjs down` |

`ORBIT_SLOT` (0 to 9) gives each copy its own ports, database and phones. The web app and Metro show a saved edit at once. After an API edit, run `node factory/app.mjs stop api` and `up` again.

## Where things live

- Cross-app rules, types and API paths: `packages/shared/src`. Texts: `packages/shared/src/i18n/en.json` and `pt-BR.json`.
- The web app reads the API through its own routes in `apps/web/app/api`. The phone calls the API directly through `apps/mobile/lib/api-client.ts`.
- Look at `DESIGN.md` before a visible change. It is long: search for the section of your screen and read that section, plus `Information architecture` and `Bans`. The drawings are in `design/canvas/app`: `node design/canvas/app/preview.mjs` opens them, and `design/canvas/README.md` says which drawing each route has. When they disagree, those two sections win, then the drawing, then the rest of `DESIGN.md`.
- Read `BRAND.md` before you write text that a person sees. `FEATURES.md` lists what the product does.

## Product rules

- Web and phone do the same thing. A change lands on both, with the same behavior, texts and errors. Only the platform layer differs: browser or native parts, cookie or SecureStore, next-intl or i18next.
- Every text exists in English and in natural Brazilian Portuguese. Never translate "Orbit". Use one word for one thing: "Delete" and "Settings", never "Remove" or "Preferences". Write a full sentence as one string, and keep a number outside of it: `"New messages: {count}"`.
- Never invent a rating, a review or a price, in a text or in structured data.
- Never remove a feature, a setting or a shortcut that the ticket does not name.
- A URL, an anchor, a main navigation label and a form field name keep their value.
- The smallest screen is 360 by 640. Every control stays visible there, with the keyboard open too.
- Use the tokens of the theme. `--primary` fills shapes and `--primary-soft` colors text. No glow, no gradient and no card.
- Every screen has a loading, an empty and an error state. Motion respects the reduced motion setting.

## Contracts and safety

- Old phone apps stay installed. Only add to an API shape, and never rename, remove or retype a field that they read.
- The web session is an httpOnly, strict, secure cookie. Phone tokens live in SecureStore, never in AsyncStorage.
- Check the shape of an outside service in its answer or its installed source, never from memory.

## Tests

- The proof of a change is a flow: a person on the real screen, the real API and the real database. It mocks nothing.
- Write a unit test only for logic with many cases. Assert what a person or a caller sees. Never mock a module of this repository.
- A test that the change makes wrong gets an update. Never weaken or delete a test to get a green check.

## Code

- Fix the cause, not the symptom. Put code that both apps need in `packages/shared`.
- Continuous motion runs outside React: CSS on web, Reanimated on the phone. A press shows its feedback before any render.
- Write no comment that repeats the code. A comment gives a reason and a link.
- Branches start with `feature/`, `fix/` or `chore/`. A pull request body ends with `Tracks orbit-habits/orbit-tickets#<n>`.
- `factory/` delivers the tickets. `factory/README.md` explains it.
