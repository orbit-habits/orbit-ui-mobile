# The drawings

`app/` holds the approved drawing of each screen of the app, on a phone and in a window. It is one page that a browser runs: the words, the presses, the 3D and both themes work. The rules behind the drawings are in `DESIGN.md` (`### The logic every screen follows`).

`landing/` holds one picture of the landing page for each width and language. The live page is in `orbit-landing-page`.

## See them

| need | command |
|---|---|
| All the drawings, in both themes and languages | `node design/canvas/app/preview.mjs`, and open the address that it prints |
| Some of them | add `?ids=today,habit&mode=light&lang=en` to the address |
| The smallest phone | add `&small=1` |
| A window | the ids that start with `wide-` |
| A picture | `node design/canvas/app/preview.mjs --shot out.png --ids today,habit --mode light --lang en` |

The people, the habits and the numbers are examples. The app shows real data or nothing.

## Where each route is

| Route | Screens |
|---|---|
| `/onboarding` | `intro-*`, `first-*`, `wide-intro` |
| `/login`, `/auth-callback`, `/r/[code]` | `login-*`, `invite-in`, `wide-login`, `wide-back`, `wide-back-fail` |
| `/` | `today*`, `row-menu`, `list-*`, `wide-today`, `wide-slim`, `wide-done` |
| `/search` | `find*`, `wide-find` |
| `/notifications` | `alerts*` |
| `/habits/new` | `new-*`, `wide-new` |
| `/habits/[id]` | `habit*`, `wide-habit` |
| `/calendar` | `calendar*`, `google-*`, `wide-calendar` |
| `/progress` | `progress*`, `wide-progress` |
| `/progress/streak` | `streak*` |
| `/progress/goals`, `/progress/goals/[id]` | `goal*` |
| `/progress/achievements` | `awards*` |
| `/chat` | `chat*`, `wide-chat` |
| `/profile` | `profile`, `invite`, `wide-profile` |
| `/profile/account`, `/step-up` | `account`, `name`, `export`, `fresh*`, `bye*`, `code*` |
| `/profile/preferences` | `prefs`, `lang`, `clock`, `week-start`, `zone` |
| `/profile/ai`, `/auth-callback/notion` | `orbit-prefs`, `notion*`, `key*`, `mcp` |
| `/profile/notifications` | `notify*` |
| `/support`, `/about` | `help*`, `about`, `guide*`, `widget-how` |
| `/upgrade` | `plans*`, `trial-over`, `pro-*`, `billing*`, `wide-plans` |
| `/wrapped` | `wrapped*`, `share` |
| `/terms`, `/privacy`, `/delete-account` | `terms`, `privacy`, `bye-how` |
| The page that does not exist, and the system states | `lost`, `fault`, `offline`, `saved-off`, `slow`, `must-update`, `new-version`, `version-ready` |
| The celebrations and the prompts that open over a screen | `party-*`, `rate`, `news`, `bring-*`, `invite-ask` |
| The home screen widget of Android | `widget`, `widget-*` |

## Change a drawing

Each screen is one function in `app/screens-*.js`, and its words are in `app/words.json` in both languages. The marks of the parts are in `app/ui.js` and `app/app.css`. Orbit and the objects come from `app/acts.js`, `app/cast.js` and `app/kit`, which have the same acts as `packages/scene`.

When the design of a screen changes, change its drawing in the same pull request. When the landing page changes, take its four pictures again.
