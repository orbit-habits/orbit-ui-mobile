> **At a glance** - the authoritative spec for every Orbit UI surface; it overrides generic and user-global design defaults. Amendments belong in the relevant sections below.
> - Anchor (D68): spacious, near-black, maximum contrast, warmth in ONE character. Canvas `#09090B`, ONE colour scheme, ONE accent, **warm orange `#C4530F`**. **No decorative glow, no gradient wash, no Liquid Glass, anywhere.**
> - Identity is carried by Orbit, the mascot, and by progress rings and rounded-square habit checks. Never by background decoration.
> - Semantic tokens only (`--bg`, `--bg-card`, `--bg-elev`, `--fg-1..4`, `--primary`, `--primary-soft`, `--primary-text`, `--primary-rgb`, `--hairline`, `--scrim`, ...); no raw hex in UI.
> - Scales: type, spacing (enumerated, gated by `local/spacing-scale`), radius, motion. Ships light AND dark, **two variants, not twelve**; mobile-first 412px shell.
> - Tokens live in `apps/web/app/globals.css` + `apps/mobile/lib/theme.ts` + `packages/shared/src/theme/`; the shared padding contract names screen, card, section, row and sheet roles on the spacing scale.
> - **Read `## Information architecture` FIRST.** It says what each surface IS, and it decides whether a surface should exist before any other section decides how it looks.
> - Sections (exact `##` names, so this line is greppable): Information architecture · Identity & anchor · Tokens · Type roles · Layout & spacing · Primitives kit · Overlay · Buttons · Surface rules · Habit list · Listing · States · Voice · Desktop density & orientation · Sub-screen navigation · Motion · Accessibility · Special surfaces · External component sources · Bans · Working model · Enforcement.
> - Read the whole doc before shaping, reviewing, or theming any surface. `## Enforcement` says which rules are gate-backed and which are reviewer judgment.

# Orbit Design System

**Authority note:** this DESIGN.md is authoritative over any generic or user-global design default. Deliberate emoji use (habit emoji wells, celebration heroes) is part of the language and overrides the global anti-emoji rule on those surfaces only.

It is authoritative for **both platforms** (`apps/web`, `apps/mobile`) and for the `orbit-landing-page` mirror. A rule is cross-platform unless it names a platform.

**Authority (D42).** Where this document and the granted canvas disagree below Information architecture and Bans, the drawing wins.

**D42: there are exactly two sources, this document and the granted canvas.**
The twenty-one-screen Claude Design export is committed at
`design/canvas/`, with the design system's 183 token values under
`design/canvas/_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/`.

**Precedence, in this order:**

1. **`## Information architecture` outranks everything**, including every drawing, on whether a
   surface should exist at all and what job it does.
2. **`## Bans` outranks every drawing.** A grant makes an export authoritative over prose; it never
   makes one authoritative over a prohibition. A drawing carrying decorative glow, a gradient wash,
   Liquid Glass or any other banned treatment **is the defect**: build without it and file it.
3. **Below those two, the granted drawing wins.** For how a surface looks, measures, spaces, states
   and behaves, a drawing in `design/canvas/` outranks the prose here, and the prose is the defect.
   A number that disagrees with a token under the `tokens/` directory named above is wrong, whatever
   this document says.

Read the drawing for the surface you are building before you read the section here that describes it.

Use the granted canvas. An export without a grant carries no authority.

**Canvas precedence:** a `linear-gradient` in `Orbit Calendario.dc.html` is non-authoritative under rule 2. See `#370`.

**Every sentence below changes an implementation choice.** Nothing here is advice.

## Information architecture

Every other section says how a surface looks. **This one says what a surface is for**, and it wins
when the two disagree about whether a surface should exist at all. This decision is recorded as D69 and D70.

### The logic every screen follows

1. One question at a time, in a block centred on the screen, with no dead space.
2. The question uses the person's words. Never a field label such as "Título". Never a system noun alone, such as "tag". pt-BR is written first and natively.
3. Orbit guides: it sits with the question, says one short line, looks at the control in focus, blinks and moves. It never shows a sad face.
4. A carousel with a back arrow and progress. A step that the first phrase or an earlier answer already gave is skipped.
5. Every choice has quick options and one free path (the person's own words plus the picker for that value).
6. No feature is removed. Each current field or action has a place in the new flow.
7. A flow that creates or changes a record ends in a centred result dialog with a sentence that matches the saved facts.
8. Every interaction has motion: select, skip, log, complete, navigate, open, close. Reduced motion keeps a still version of each.
9. Orbit is the app, the AI and the mascot. The name of the old second character appears nowhere a person can see.

### The positioning, written as a test

`BRAND.md` states it: **Orbit is an AI that tracks habits, not a habit tracker with an AI.** Applied
to a screen, that sentence is this test, and it runs before any visual work on that screen:

> Delete the AI from the design. If a person can still start a routine, change one, understand one and
> restart after a miss in the same number of steps, the screen has failed the positioning.

**The inverse is also a failure, and it is the more common one.** Routing a fast, deterministic
action through the assistant to make the AI look central makes the product worse for the person it is
for. A design that fails either direction is wrong. Both tests are applied, never one.

### The AI is a layer with a front door, never a destination

**Ideas library:** a second full view inside the conversation layer, with no route, URL or sheet. A 48 icon control labelled `Browse ideas` (`Ver ideias`) in the conversation header and one ghost action with that label in the empty thread open it. Its `AppBar` back control is labelled `Back to conversation` (`Voltar à conversa`). Escape on web and Android back return to the thread before closing the layer; opening focuses the library heading and returning focuses the entry control. The thread and composer draft stay mounted. A quiet 12px push at the standard duration shows the hierarchy; reduced motion keeps only the opacity fade. A persistent search searches the current language across permitted categories, while one horizontally scrolling, non-wrapping chip row selects one category at a time, starting with Start. Template results paginate at eight ideas. The active [Ideas composition](design/canvas/Orbit%20Astra%20Ideas.md) (#1611) uses one column of neutral radius-20 actionable cards, inline 24px intent icons and only the twelve approved translated prompt examples. Compact records use `PADDING.recordInset` (16), with 12 between cards, 24 between groups and 4 between title and example. Live suggestions use the same neutral cards under `For you now`, keep a supplied intent icon without a fallback, and disappear during a nonblank search. The library heading uses the sans h2 type role. Search uses the shared Input with its action placeholder and accessible name, without a separate visible label. The category strip retains a visible horizontal scrollbar as its overflow cue. A selected category chip replaces its repeated visual heading; the region keeps its accessible category name, and search retains category headings. Idea rows carry no repeated Orbit attribution; their existing complete-request and slot-preparation behavior stays with the conversation owner. Both platforms retain one column at wide widths inside the centred 740px conversation allocation, and grow naturally at 200% text. Calendar ideas require Pro access and a Google Calendar connection. Offline and daily-limit reasons appear above disabled rows. A complete idea sends once; an idea with slots returns to the composer with the first slot selected. An existing draft uses `prepareChatRequest` to keep the draft and retain the idea above the composer until the draft is cleared. A search miss names the query and offers `Clear search` (`Limpar busca`).

#### Ideas library surface inventory

| # | Surface and states | Web owner | Android owner |
|---|---|---|---|
| 1 | Conversation header browse control, enabled and keyboard focus | `chat/conversation.tsx` | `chat/conversation.tsx` |
| 2 | Empty-thread ghost browse action, short and scrolling viewports | `chat/chat-empty-state.tsx` | `chat/chat-empty-state.tsx` |
| 3 | Library AppBar, named back control and initial heading focus | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 4 | Persistent localized search, resting, focused and populated | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 5 | Category strip, initial selection, changed selection and horizontal overflow | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 6 | Intent cards, selective examples and search pages, first, middle and last page | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 7 | Live icon actions, populated, absent and hidden during search | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 8 | Calendar category with Pro and Google, absent without either | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 9 | Offline and daily capacity, including concurrent voice activity | `chat/conversation.tsx` and `chat/prompt-library.tsx` | `chat/conversation.tsx` and `chat/prompt-library.tsx` |
| 10 | Search miss, query announcement and clear action | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 11 | Escape or Android back, trigger focus and disappearing-trigger fallback | `chat/conversation.tsx` | `chat/conversation.tsx` |
| 12 | Editable slot selection and retained draft with a deferred idea | `chat/conversation.tsx` and `shell/composer.tsx` | `chat/conversation.tsx` and `shell/composer.tsx` |
| 13 | Complete idea sends once and returns to the thread | `chat/conversation.tsx` | `chat/conversation.tsx` |
| 14 | Pushed entrance, return and reduced-motion cross-fade | `chat/prompt-library.tsx` | `chat/prompt-library.tsx` |
| 15 | Shared catalog, both locales, slot parser and layout coverage | Shared prompt tests, component tests and CI layout case | Shared prompt tests and native component tests |
| 16 | On-demand library load failure, retry, reopen and retained conversation controls | `chat/conversation.tsx` | Bundled library, no chunk load |

Owners above are under each app's `components/` directory. Both languages and both appearances use the same owners. The catalog is local. Web loads the library code and catalog when the view opens, with no visible loading indicator. A failed load shows the existing error state and retry action inside the library, retaining its AppBar back control and the mounted conversation. Returning and opening again retries the import without reloading the app. Android bundles the library. Live suggestions can be absent while their existing producer loads or fails.

**Conversation copying:** message text stays selectable on web and Android. A copyable block in an Orbit reply carries one copy control; every fenced or indented code block qualifies. No message carries a per-message copy control. The small control sits in its own row above the block, never over its text; this rule supersedes the per-message copy pill in `design/canvas/Orbit Astra Conversation.dc.html` (#1388).

**Compact Orbit answers.** Orbit read blocks omit manual refresh and footer links to shell destinations.
The one exception is a stale signed read: it offers one named refresh icon to recover its saved answer.
Account, calendar, day summary, goal list, recap and streak answers keep their useful rows,
figures and in-place actions; Perfil, Calendário, Hoje and Progresso remain shell destinations.
The streak figure and plural day unit replace the separate current-streak label.
Comparison verdicts and bars replace the separate variation row; percentages are optional.
Signed paging and useful disclosure remain named icon controls. Write previews retain edit,
reject and one filled primary approval. Frame inset is 16px with a 12px content rhythm.

The negotiated **gamification** read (#1619) retains its signed refresh control and the existing
Conquistas related action. Its nullable source sections keep level-only, achievement-only and
combined answers focused. A requested streak reuses the Progresso streak figure, DayStrip and
read-only FreezeBank from the saved snapshot and resolved date. A streak-only answer uses its
own heading; a combined answer labels the streak section separately. No absent source adds figures.
Like every other signed read, it shows that control only while the answer is stale.

**Conversation participants:** the first message in each consecutive run of Orbit messages starts
with the 24px small static face on its own row at the thread's 16px inset. An 8px gap
separates the mark from the first content below it. Following messages have no mark or reserved
avatar space. Prose, previews, read blocks, charts, tool traces and follow-up actions share the
composer's leading content edge; blocks also fill its trailing edge. A running tool trace uses
the same structure, showing the mark only when no Orbit message precedes it in the run.
Messages and blocks keep 16px gaps. The person's messages keep their right-aligned bubble with
no avatar or reserved space. The pending reply uses the same mark row and 8px gap above its
indicator, so the first reply replaces it at the same content edge. This participant structure
supersedes the side-by-side avatar column amendment in
the conversation drawing in `design/canvas/`.

**The AI has no route and no Android tab.** The wide web sidebar's conversation row opens
its conversation as a layer; that row is navigation chrome, not a fifth destination.

1. **The front door** on Hoje is one fixed conversation entry in the compact shell only:
   the live Orbit at 48 on a solid `--bg-elev` circle with a 1px `--border-control` edge, the size of its 60 press target. Android at every width and web below 1024
   show it. It sits directly above the create habit `+` button and replaces the Hoje composer. It never
   moves and has no drag. Wide web (1024 and above) has no conversation entry button, and its sidebar
   row is the only entry. Hoje has no composer dock. Its accessible name is `Falar com o Orbit` / `Talk to Orbit`.
   **One set of 3 to 6 suggestion chips built from live state**, never from a static list, sits
   above the conversation input: what is overdue, which streak is at risk, which habit has no goal.
   The empty state adds no opener chips; the daily limit shows none. Chips hug their labels in
   one scroll row, never ellipsized, with the next chip peeking at its edge.
   Habit detail keeps its own composer at every width, with its habit chips in one scroll row.
2. **The layer** is an inline AI affordance on every object it can improve. Schedule, breakdown,
   emoji, reschedule and goal link are all **proposals a person accepts or edits**, never silent
   writes.
3. **The conversation opens full screen at every width**, with its own header, thread, live chips
   and composer. It is not a navigation destination and it never earns an Android tab.
4. **Orbit speaks first.** Proactive check-ins are part of the architecture, not a preference buried
   in settings. See **The proactive line** below.

**The remit is curated.** Orbit reads tasks from the Notion pages the person shares, read-only. Orbit owns habits, sub-habits, checklists, tags, goals, calendar, schedule,
notifications, metrics, feature explanation, and read-only record rows for API keys, profile, plan,
and referral. Key rows show name, prefix, dates, and state. Plan rows describe the current plan
without prices or upgrade actions. **Billing management, API-key management and account deletion
are not reachable from the chat surface.** API-key management and account deletion are the only two
step-up operations in the product and are settings a person taps once. Billing is not a step-up
operation because the Stripe customer portal authenticates the person itself. It remains a provider
handoff from the Subscription flow under Profile. An assistant that can sell a subscription
contradicts the voice pillar "describe, never sell". API-key management and account deletion stay
available on the MCP surface, where an external
client asks for them deliberately.

### The shell

| platform | navigation | conversation entry |
|---|---|---|
| **mobile** | bottom tab bar, **four** destinations: Hoje, Calendário, Progresso, Perfil; one row with capped labels and a full-size long-press viewer as specified below | fixed conversation entry on Hoje, stacked directly above the create habit button |
| **web** | sidebar, the same four at 1024 and above; compact tab bar below 1024 with the same label cap and long-press viewer | sidebar row at 1024 and above, with no entry button; below 1024 the same fixed conversation entry on Hoje as mobile |

**No navigation drawer and no hamburger on either platform.** Navigation has four destinations.
The wide web conversation row is a button opening a layer with no route. A bottom sheet, menu or dialog
that holds secondary content is not navigation; in the compact shell (Android at every width, web
below 1024) it is the default home for that content. The conversation entry stays visible on Hoje. Habit detail keeps its own composer at every width.
Calendário, Progresso and Perfil clear the tab bar or the wide column bottom without a composer dock.
Hoje's selection tray stays pinned at both widths while selection is active, with exit, select-all,
delete, log, skip and move controls. It occupies
the destination's bottom slot, named `composer` in the shell reference contract, at every width. Resting Hoje
passes no bottom content at any width. Transient notices keep the separate `notice` slot. A visible notice
ends 24px above the next bottom chrome, the tab bar or the pinned slot, so a toast never touches it (#2051).
In the compact shell, the bottom viewport is never taller than what it shows. On resting Hoje with no notice,
the habit list ends at the top edge of the tab bar, with no empty band where the composer was.

**The conversation opens full screen on both platforms.** In the compact shell it covers the whole
screen, including the tab bar. On wide web the sidebar stays visible and the conversation replaces
the destination's header, scroller and bottom chrome in the centred column, capped at 740, from
its top inset to the viewport bottom. Its header, thread, chips and composer have the same layout
at every width. The header is NavHeader: minimum height 56, a start-aligned 16 small static face
at the 16 header inset, centred vertically with a 48 close control carrying a 20 X. The glyph
replaces the visible title; the header heading keeps the accessible name `Orbit` once.
The composer has a top hairline and 16 padding,
aligning its pill with the thread's 16 inset. The empty thread centres Orbit, the title and
disclosure in `--fg-3`. The shared empty-state mark is Orbit at 96. Mark, title, browse action and disclosure form one group with 24px gaps inside symmetric padding, centred in the thread area above the composer block. The [empty-state inventory](design/empty-state-surfaces.md) names every shared consumer and its verification (#1896).
**Orbit pending reply:** sending immediately reserves one 24px line at the next assistant
turn's start edge, after the thread's normal 16px gap. A new Orbit run keeps its 24px mark
on the row above with an 8px gap before the indicator; continuations reserve no mark row.
Three neutral dots pulse in opacity
for state indication, using the standard easing and four slow-duration units per cycle.
Use the existing skeleton pulse count, then keep the dots static so automatic motion ends
within five seconds.
The dots remain visible and static under reduced motion; pause the pulse outside the feed
viewport. Replace the line in the same render as the first reply text, tool step or block,
without an assistant entrance translation or exit delay. Clear it on error, cancellation or
the allowance notice. Keep the feed busy and announce work once through a stable polite
region outside the feed, independently of the dots; every completed answer, including a block-only answer, retains one turn announcement.

Every conversation entry, including the proactive line, the no-habits action and habit detail's
own entry, opens this same layer. Closing it restores the underlying surface and its selection.

**Conversation header surface inventory:**

| Surface | Owner | States sharing the header |
|---|---|---|
| Web conversation in the compact shell and wide content column | `apps/web/components/chat/conversation.tsx`, mounted by `apps/web/app/(app)/layout.tsx` | Empty, populated, streaming, working, loading, offline, at capacity and error |
| Android conversation at every window width | `apps/mobile/components/chat/conversation.tsx`, mounted by `apps/mobile/app/_layout.tsx` | Empty, populated, streaming, working, loading, offline, at capacity and error |

Sidebar, Hoje conversation entry, proactive line, no-habits action, habit detail, notification, import and deep-link entries
all open these owners through the conversation store; no entry owns a separate header.

**Each composer pins to the bottom of its content column.** The sidebar carries the brand row with
the lockup at the start and the Avisos bell with its neutral count pill at the trailing edge, a control row with
the theme action at the start and the collapse control at the trailing edge, then the search control, the conversation row directly above Hoje, the four
destinations in tab order, one filled create action, and the account row.
The conversation row uses destination geometry: minimum height 48, radius 12, 12 inline padding,
12 gap, the 20 small static face and a 14/500 `Falar com o Orbit` / `Talk to Orbit` label with `translate="no"` on the name Orbit in both locales.
The visible label supplies the accessible name once. Collapsing the sidebar hides the label in
the same way as the other destination names, retaining its accessible name and tooltip.
Hover, press, focus and active treatment match the sibling destination rows.
The list gap is 8, so sibling feedback fills keep 8 apart. While the conversation is open, only the conversation row draws the current-position
treatment: the `--primary-soft` label. Its small static face keeps the `--fg-1` planet and ring at rest and
while open, because the moon is the face's one accent (Identity). The destination retains
`aria-current="page"` because the route stays unchanged, but draws no current-position treatment.

**The way in must be visible.** In the compact shell, Hoje's conversation entry is Orbit itself: the live mascot at 48 on a solid `--bg-elev` circle with a 1px `--border-control` edge. The circle is the 60 by 60 press target, with 0.96 press feedback on the shared press tokens. A pointer hover paints the opaque `--bg-elev-hover` fill of that circle, and keyboard focus draws the standard 2px focus ring around it, on web and Android. With reduced motion it is still and keeps no scale. No neutral fill reaches 3:1 against what scrolls behind the entry, so the edge carries the 3:1 boundary in light and dark mode: `--border-control` measures 3.92 dark and 3.34 light against `--bg`. The circle has no glow, no gradient and no shadow. It sits in the create FAB's trailing column, directly above the create FAB and centred on it, with `ASTRA_BUTTON_GAP` (24px) between the two press targets, so the focus outline keeps the 8px interaction fill clearance from the create FAB's canvas ring. The create FAB shows on the first frame, before Hoje has loaded, so the entry does not move when Hoje settles. The create FAB hides only when Hoje settles with a load error or an empty list, or while a surface is open (selection, the create screen or a list surface). When the create FAB is hidden on purpose (another destination, a parent habit drill-in, or one of those cases), the entry takes the create FAB's own position. It never moves, never floats over content on its own, and it never covers the tab bar. It has no drag, no long-press move, no keyboard move and no stored position. On web, keyboard focus reaches it after the page and before the create FAB and the tab bar. Wide web mounts no entry button and keeps the sidebar row. Habit detail retains its mark-only composer entry. On a view that shows the conversation entry, the entry and every Orbit line on that view run the idle loop together on one shared clock (Orbit's motion).

A tap opens the existing conversation layer; web Enter and Space also open it. Sheets, selection
and the conversation withhold the entry; the create FAB keeps its position. While both controls
share the column, the shell reserves end-of-list clearance of 176px (`ASTRA_STACK_CLEARANCE`: the
16px column inset, both 60px circles, `ASTRA_BUTTON_GAP` and the 16px row gap), so the last row
scrolls fully above the entry. The shell holds that clearance while sheets, selection or the
conversation withhold the entry, so the end of the list does not move. The column counts as
stacked while the create FAB is present. When the create FAB is hidden on purpose, the
entry stands alone and the 96px create FAB reservation applies. Web caps the inset used when scrolling to
focus at half the scroller height so a short window can reveal its focused controls.
The conversation retains live suggestions, the draft, attachments, AI disclosure, running reply
control, queue and the proactive line's destination.

**The conversation row keeps the label `Falar com o Orbit` / `Talk to Orbit`; standalone actions keep their visible action label beside the small static face.** Actions drop the appended brand word, never their label. Menu items use the same full row geometry, padding, hover, press and focus as their siblings, with the label supplying the accessible name once. Habit and goal analysis, empty-list entries and reschedule retries show their short action labels. Inline form-field fill controls for emoji, date, tags and frequency remain icon-only with specific accessible names. Composer entry and send retain their drawn icon controls. Suggestion chips, idea cards and proactive prose keep their useful request text without appended branding. Composer send keeps one upward arrow while a reply runs, with its localized Add to queue name and no mascot. Input remains editable. The AI outcome and the lapsed-plan AI messages line use the small static face in place of a generic chat icon, keeping the shared row anatomy, icon size and colour.

The composer has no collapse control. The composer always shows its full content, and the
suggestion row uses the full composer content width. Device preferences ignore the retired collapse
choices. The owner inventory lives in `design/astra-mark-only-surfaces.md`.

The composer's text composition reserves one inert text-action slot across inline and Add-menu
routing, clipboard availability and allowance states. Its persistent input label has an intrinsic
sizing owner with matching input metrics, present in web server markup and the first client
layout. Actual visual lines bottom-align their own input and controls; the last line retains the
4px field inset. The 56px field minimum allows named controls to wrap (#1607).

**Avisos is reachable from every destination.** In the compact shell (Android at every width,
web below 1024), Hoje and Calendário pass a header row with a minimum height of 48 to Shell412.
The Avisos bell is the last control at the trailing edge, with a hit area at the touch floor and
a neutral count pill: absent at zero, capped at 9+, no dot, no accent. Hoje holds search, options
(`dots-vertical`), theme and the bell. No date navigator carries a separate Hoje jump control; its centred
date or period label returns to today. Calendário holds options, theme
and the bell. Progresso and Perfil start with a minimum-height 48 row holding theme before the bell at the
same trailing edge; that row scrolls with the page and carries no screen title. Avisos does not
repeat the bell. Screen options always use `dots-vertical`.

**Back-to-top belongs only to Hoje**, as a small top-centre pill below its pinned header, separate
from the create FAB. Reselecting the active root tab scrolls that root to the top on every root.

### What each surface IS

The middle column is the surface's whole job. The right column is the thing it is most often mistaken
for, and building that instead is the defect.

| surface | its job | what it is NOT |
|---|---|---|
| **Hoje** | what do I do now | not a dashboard, not a summary, not a feed |
| **Calendário** | where did the time actually go | not a second habit list, not a data view |
| **Progresso** | am I moving | not a trophy cabinet, not a chart gallery |
| **Perfil** | change one setting and get out | not a profile, not a home for anything else |
| **Habit detail** | is this one holding, and change it without leaving | not a read-only record |
| **Habit create and edit** | describe a habit in as few decisions as possible | not a schedule configuration form |
| **Goal** | what a set of habits adds up to | **not an object you create from a menu** |
| **The conversation** | say what you did or what you want, and have it happen | not a transcript, not a help desk |
| **Onboarding** | produce one real habit the person typed. Per the owner’s decision, onboarding ends with the free Pro trial step, or the Orbit Pro paywall for an account not on a trial; this replaces D69 item 17 for that final step only. It is a one-question flow that Orbit leads. | not a tour, not a quiz, not a preference survey |
| **Upgrade** | more AI messages with Orbit | not a feature matrix |
| **Subscription** | understand the current plan and hand billing changes to its provider | not a shell destination or a billing back office |
| **Auth** | get in without friction | not a place to explain the product |
| **Wrapped** | close a period and feel it was worth it | not a report |

### Hoje habit views

Hoje keeps one full-width SegmentedControl at the top of its content, below the shell header
actions and above the date pager, on web and Android at every width. Its labels are Hoje, Todos
and Geral in pt-BR, each one word on one line at the default text size. The chosen view persists
in `activeView`. Only Hoje shows the date pager, its date-bound notices and the single Orbit slot.

Hoje lists the selected day's habits and overdue work when viewing today. Todos keeps scheduled
habits across dates, grouped with overdue work first and then by due date; completed one-time
habits appear through Show completed. Geral lists habits with no set day, with completed habits
behind the same control. Showing general habits on Hoje is a separate preference. Every view
retains sub-habits, row actions, search, selection and creation. At every width, the header search control expands
an Input above the view switch and filters the current view in place, preserving its date and frequency scope.
Wide web keeps the global command palette in the sidebar separately. Todos and Geral act on the current
account day regardless of the day last visited in Hoje; creation in Geral defaults to no set day.

### Perfil settings navigation

Perfil starts with the account row, then Preferências, Orbit and Notificações. Each entry opens
one sub-screen with a page title and a visible back control returning to Perfil. Every top-level row
carries a 24 leading icon: `User` for the account row, `Crown` for Orbit Pro, `Settings`
for Preferências, `OrbitMascot` for Orbit and `Bell` for Notificações. A row title and its value or
description each take one line. The trial end date lives on the Pro screen. Calendar sync opens the Calendários sheet, its one home. The account row
keeps the name and email; the position directly beneath it stays available for Orbit Pro.

Conta owns edit name, data export, usage analytics, fresh start and account deletion, in that order.
Deletion is last and keeps its danger label, confirmation and step-up. Preferências owns timezone,
week start, clock, language and showing general habits on Hoje. Theme switching belongs to the shell. Orbit owns Conexões: Google Calendar opens the Calendários sheet through `/calendar?import=1`, as does the retained Sincronizar calendário row on Perfil. Notion opens its connection sheet, with the page picker in Notion and a confirmation before disconnecting and deleting stored records. Orbit owns today's allowance,
feature switches and Pro gates, then API keys and MCP. Notificações owns the current push-device
controls, product email consent and the note that habit reminders live on each habit.

Mais do Orbit stays inline with Orbit Wrapped, Android widget, calendar sync, support and about,
in that order. Calendar sync opens the Calendários sheet, its one home, and keeps its Pro gate.
Mais do Orbit rows carry no descriptions that repeat their titles. Sign out is the final top-level row. Each setting
has one home; the retired Preferências, Avançado and Recursos de IA pages redirect to the new
sub-screens and never carry a second copy.
The Suporte row opens the support form. Sobre carries no internal naming note.

### Progresso overview and detail navigation

Progresso opens with the last 30 days: one neutral bar chart, three short figures
(completion rate, active days and best weekday), then the most consistent habit as a row.
Each figure answers one question. There are at most four figures, including the habit row.
The root never opens with a large streak numeral or repeats the detail below its entries.

Between the window and those rows, `Habits you want to avoid` lists each running habit to avoid
with its clean days, one row each, and a row opens its habit. A person with none does not see the
heading. A failed read keeps the heading with a retry.

Three icon-led rows follow, using the Perfil sub-menu pattern. Sequência opens
`/progress/streak` with a stable summary: current streak, day strip and one Freezes row.
Its trailing value uses the bank’s count / capacity format in the secondary foreground.
The row opens a sheet holding longest streak, tier, legend, freeze bank, next freeze,
protected days and repair. The count stays visible in repair states; existing repair
labels do not fit the single-line summary at every compact width in both locales.
Metas opens `/progress/goals`
and owns creation, filters, reordering and the existing goal detail actions.
Conquistas opens `/progress/achievements` and owns the level and XP row followed by the
achievement categories. Its supporting line names level and XP so that home is findable.
Keeping those together preserves the granted level and achievement composition with three
choices on the root, rather than adding a fourth screen for one row.

Each detail has its own URL, PageHeader and a visible back control to Progresso. A failed
or loading detail never blocks the overview or the other entries. Empty and locked states
stay with the subject they explain. The overview keeps its navigation rows in every state.
All existing figures and actions have one home, reachable by one row from the overview.
Both platforms keep a centred column capped at 740px, 16px content insets and small,
label-hugging actions in wide windows. This amendment supersedes the inline detail stack
in the Progresso drawing; its detail compositions and semantic tokens remain authoritative.

**Orbit answers, then the person asks the next thing.** Behind `orbit_guided_flows`, the overview
opens with Orbit and one line that answers "am I moving" from the 30-day read: the active days,
a selected day, the return after a gap, or the empty window. The line never counts misses and is
absent behind the Pro gate. The window heading is the question `Como foram seus 30 dias?` and the
three rows sit under `O que você quer ver?`. A press on a bar changes the line to that day. A
figure that changed since the last visit rolls once. Sequência draws Orbit at 48 beside one fact,
shows the repair on the screen in a gap, and runs the repair as a one-question flow that closes
with the result dialog. `design/progress-surfaces.md` lists the owners and the states.

### The month completion rate has one definition

One client definition is required because no endpoint supplies this window.

**The rate is completions divided by scheduled OCCURRENCES, counting only days that had something
scheduled**, up to and including today in the current month, and the whole month for a past month
because every day in it has been lived.

Not every day in the month, which makes the current month read low until the last day. Not every
elapsed day, which counts days with nothing scheduled as successes. The month response carries
`(Habits, Logs)` and no per day status, so this figure is a client computation and the rule has to live
here rather than in the server.

### The core loop is never mediated

**Marking a habit done is one tap, optimistic, deterministic and offline tolerant.** No model call, no
network wait, no confirmation. This is the single interaction the product may never make slower, and
no future surface may re-route it.

Saying "I did X, Y and Z" to Orbit is a **different** interaction with the same outcome, and it does
go through the model as a bulk operation. Both exist. Neither replaces the other.

**Confirmation is decided by reversibility, never by item count.** Bulk log and bulk skip are
reversible and therefore carry no confirmation. Bulk create, bulk delete and anything that removes
data carry a confirmation. **A reversible action without a working undo is not reversible**, so the
gate cannot be dropped before undo exists.

### The proactive line

**Hoje has one Orbit slot above the date, on web and Android.** It shows exactly one item in
this order: an unread proactive check-in, otherwise the returning line, otherwise today's daily
summary when the account can receive it. The summary keeps its on-demand query, account timezone
refresh and plan behavior. Its first sentence occupies the same slot; pressing it opens the full
summary as Orbit's newest message, preserving the existing conversation. The AI disclosure remains in empty and populated
conversations. Loading, error and retry use that same line;
the free plan's line opens upgrade. A disabled summary preference or absent summary leaves no line.
There is no separate daily-summary section, heading, AI badge or summary-specific button on Hoje.


The line and the push open the current item as Orbit's first message, with its full text and one
action. The action sends the item's prompt through the normal conversation and preview flow.
The line stays available at the daily message limit and offline using the last fetched item;
its action is disabled with the limit or offline reason. An ended item keeps its text and disables
its action with an explanation. The Perfil Orbit notifications switch controls push delivery only.

Orbit reaches the person before the person opens the app. The push is a **pointer**, never the only
copy: the same content sits at the top of Hoje, and **the whole line is its action**: one press target with a minimum height of 48 and Orbit at 48 at the start edge, with a padded press and hover fill and no separate link. The sentence is prose: at most 2 lines, with the full text in the conversation. Its accessible name is the visible sentence; the destination goes in the Android hint and the web description. The name is never `Abrir conversa`, which the habit-detail composer glyph owns. Two consequences are
deliberate. The proactive layer has a visible place to be audited instead of only firing into the
void, and a person who denies notification permission still gets the whole mechanism.

The **periodic retrospective is delivered here**, on a cadence, and has no navigation entry. When
there is nothing worth saying, nothing fires, which is what deletes its empty and no-data states
structurally rather than by designing them.

**The line replaces itself. It never dismisses and it never persists.** The slot
carries the single most relevant thing Orbit noticed, and acting on it advances the slot to the next
thing. There is no dismiss control, because the audience is a person who is already overwhelmed and a
dismiss control makes the top of the busiest screen one more chore. There is no persistence either,
because a line whose action the person will not take parks there and stops being read. **When none of these items applies, the slot is absent**, not empty: the line collapses and the date follows the habit-view switch.

### Generative blocks

**The assistant almost never answers with plain prose.** A read-only card is a screenshot of the app
pasted into a chat. Every block is interactive.

The first block set, in build order: the **preview** block for anything Orbit is about to do, the
**habit list** with in-place logging, the **clarification** block asking one short question with
tappable answers, the **metrics** block, and the **breakdown proposal** with its rows and its
frequency control.

The **choice** block asks one question with two to four option rows. Single select uses
`SelectCheck` radio rows with one roving tab stop and arrow-key selection; multi select uses
`CheckRow` rows, each in the tab order. An explicit Send action submits, never arrow movement.
Optional free text has a visible Input label and a 500-character limit. The **pick list** block
uses proposed CheckRow items and one Review action that requests the existing write preview;
nothing is written until that preview is approved. Both actions are unfilled, guard double presses,
and disable every control while acting. Option labels are at most 20 characters and descriptions
at most 24, each on one line at default text size. The option set stays in one column. Above font
scale 1.3 or web text zoom 130%, rows grow and option text may wrap; never ellipsize at 200% text.
Pick list labels are habit names: give them the full available row width, wrap between words to
at most two lines, then ellipsize, with the complete name accessible and one tap away through
the label expansion control. Expanding the name leaves its separate checkbox selection intact. Item detail stays on one
line at default text size. Every row is at least 48 high. Selection labels use `--fg-1` when selected
and `--fg-2` at rest; completed habit rows retain their completion colours. Acting, offline, limit
and inline errors share one status line below the trailing action. Review prepares a preview.

A block that waits for an answer has a close X at the end of its title row. A close ends the block
with its closed line and never sends a message.

Answers become the next user turn, with labels formatted by `Intl.ListFormat` in the person's
locale and ids carried separately in `blockAnswer`. An answered block collapses to a glyph and one
`--fg-3` line naming the selection. A later message other than the block's own answer or reply, or a 404 or 410, closes an unanswered block;
409 says it was already answered; 400 retains the selection with an inline error. A terminal line that
the block's own Send settles receives focus without a focus ring and announces through focus alone,
unless focus already moved elsewhere, such as into the composer, when the Send settles. A block
that mounts closed, or that a later message, an expiry or a close ends, takes no focus for its
terminal line. Only the status line is a polite live region. Offline retains
selection and disables submission with a reason. The daily message limit disables choice Send
with a reason; an identical retry of a failed or uncertain answer stays available. Recovery keeps
the same block id, selected ids in the same order and free text, and refreshes profile usage from
the server instead of adding a local charge. A changed answer keeps the limit gate. Pick list
Review stays available because it spends no message.

The **question** block composes one to ten required questions inside BlockFrame. It reuses
RadioRow for single choice and yes or no, CheckRow for multiple choice, and the labelled Input
for an allowed custom answer. A single choice or yes or no uses either its typed value or custom
text; multiple choice may combine both. The recommendation uses the existing neutral Recommended
copy. Supplied prompts, option labels and scale end labels wrap naturally inside growing rows.
The header uses the supplied title or the first prompt. The supplied progress count remains
separate from the local answered count because their totals can differ. Send validates every
question, displays an inline hint at each omission and focuses the first. No initial scale or
slider value counts as answered. Acting disables all controls; success locks to the existing
selection summary. Failure retains answers and identical recovery; expiry, later turns, offline
and allowance follow the existing choice lifecycle. Asking and answering never authorize a write.

The **day summary** combines its ring with today's habit rows and the habit list's in-place log control; it shows at most 20 rows, then a count and the Hoje link. The **calendar** block uses EventRow with time or all-day copy and a source when more than one calendar is connected; its trailing action opens the Calendários import sheet with that event selected for review. The **streak** block keeps DayStrip and a read-only FreezeBank, with its action opening Sequência. The **goal list** uses ProgressBar and the tracking badge, names linked habits as the source of derived progress, and opens the goal or Metas. The **metrics** block keeps BarChart, adds at most three StatTile figures with the Progresso vocabulary, and opens Progresso or the habit. Habit, goal and event rows subscribe to live query state; a reply snapshot never decides whether a habit is done. Each block uses BlockFrame for loading, resting, acting, partial failure and stale state, with errors in its actions area.

The **gamification** block reuses Progresso's `LevelSummary` and `AchievementTile` components
inside BlockFrame. A present profile supplies only the level, title, XP and next-level bar.
A present achievement catalogue supplies its complete collection with the existing localized
name, description, earned disc and individual progress; an empty catalogue uses the existing
empty line. Absent sections add no figure or placeholder. Profile streak totals and nested
achievement metadata never broaden a focused answer. Refresh sends the original signed token
to the dedicated gamification route and preserves the resolved scope. One compact status keeps
failed refresh actionable without replacing the saved figures. The existing related action opens
Conquistas in Progresso, including on saved replies and during recovery.

A reply is an ordered sequence of text and block parts. A client skips an unknown block kind and keeps the rest of the reply. At most one write preview appears per reply.

**Lean answer composition.** For negotiated replies, the API selects the leading interactive
answer from successful typed results. Preserve its validated order; legacy fields cannot add a
second copy. Supported data replies have no surrounding prose by default and at most one short
essential line. Independent blocks appear only for distinct requested subjects. Operations retain
their original preview and persisted terminal state, including partial failure and uncertainty.
Clarification questions belong inside choice or pick-list blocks. Never shorten an execution error
to satisfy a copy limit. A missing or malformed sole answer uses readable legacy recovery or the
localized unreadable-answer line.

Follow-ups are optional, zero to two existing `sm` ghost pills in one horizontal row with the
existing 8 gap, hugging their short labels. Keep the accessible group name without a visible
heading. Send the full question once; retain absolute query scope in conversation history.
Long legacy questions and truncated labels may be omitted instead of inventing shorter copy.
Populated conversations omit generic composer suggestions. Empty-thread live starters and Ideas
retain their existing behavior and drafts. Running tool feedback remains transient; completed
steps use the existing collapsed disclosure after their answer.

Feature help, advice, small talk and no-data proactive nudges use one to three short lines without
headings, unsolicited lists or caveat paragraphs. A relevant existing screen/tool action remains
available. Proactive requests returning data use the same registered blocks. Data-backed proactive entries negotiate the shared chat capabilities on both platforms and lead with the validated block from the proactive response. They retain the registered block's original read scope and refresh behavior, without repeating the saved notification text. Missing or unusable parts retain the legacy entry. Sparse notification facts cannot fabricate read results. Requested code explanations retain selectable Markdown and
independent code-block copying.

The **habit ranking** block uses one BlockFrame with no header count, chart, totals or repeated
prose. Its two date lines show the resolved inclusive first and last dates, including the year.
ListRow rows show the server rank, habit name and emoji, then the localized completion count with
its unit. Names retain the full accessible name and open the actual habit. Rows grow at 200% text;
counts remain whole. Show more appends the next server page without replacing earlier rows.
It retains focus while loading and moves focus to Refresh when the final page removes Show more.
Refresh uses the original signed query, preserving its absolute dates, scope and metric. One short
inline status covers partial results, changed rankings, offline requests and failed actions. Removed
habits offer the same exact-query refresh. Empty rankings use one short line inside the frame.
Unknown or malformed blocks remain skippable; a sole unreadable answer shows a localized line.
The focused composition and surface inventory live in `design/canvas/README.md` under
**Habit ranking block amendment**.

Six rules govern all of them:

1. **Three-way state split.** Business data is server owned and re-fetched. UI state, meaning
   selection, expansion and sort, is client owned and is **never** sent back as though it were data.
   Durable state is declared explicitly.
2. **The client withholds the payload.** A write action's arguments do not reach the block until the
   person approves. The gate is structural, so no prompt can talk past it.
3. **One batch preview, per-item edit, one accept.** Never N separate confirmations. Irreversible rows
   are visually distinguished, the preview never auto-dismisses, and the actions are approve, edit and
   reject rather than a single OK. A partial failure reuses the same per-item rows with a status glyph
   per row.
4. **The answer arrives whole.** Withhold provisional answer prose until final delivery. Keep pending dots or running tool feedback during work. Preserve the reading position when the final parts arrive, without entrance motion. A block-only answer completes and receives one localized polite announcement.
5. **A stale block says so.** When the record's `updatedAt` is newer than the block's snapshot, the
   block states it and offers a refresh.
6. **Announcements are card-scoped.** The message list is an ARIA feed, each block's own state change
   lives in a `polite` live region local to that block, and `aria-busy` is set on the feed for the
   duration of a batch operation.

Rules 5 and 6 have no published precedent anywhere. They are Orbit's, and they are stated here because
the alternative is that every block invents its own answer.

### Focused reads

`periodTotal` shows one server figure, its unit and resolved dates. `periodComparison` shows both
windows, their server values and supplied delta. A zero baseline omits the relative percentage.
Dated habit and history rows retain their dates and typed values, including zero. Period metrics
use their declared window and null-rate meaning. Current completion, goal and calendar eligibility
never replace the displayed snapshot. Derived goals name their actual linked habits once.

Every read family retains its supported actions: logging, record navigation, notification mark-read,
referral copy/share, exact-query refresh or signed paging. Tags and templates have no invented
destination. Keys expose safe metadata; plans contain no added price, upsell or checkout.
Refresh and paging use the API's signed absolute query identity. A changed page revision requires
refresh before paging. Useful snapshot content stays visible through failed reads and offline
recovery. One compact state owns stale, partial or failed recovery, with no freshness box.
Recap figures and dates lead; Show more discloses its supplied narrative and habit detail.
Current and longest streak figures remain reachable in that disclosure. Show less returns to the
focused figures, and a card-local polite live region announces the disclosed narrative sections.
Stale reads retain disclosure and valid navigation beside Refresh in the footer; signed paging
waits for a refreshed revision. Stale write previews keep withholding their execution actions.
The focused read amendment in the canvas README and active conversation drawing defines these compositions
from existing BlockFrame rows, number formatting, ghost actions and the granted neutral chart.

### The proposed state

**A value the machine inferred looks different from a value the person entered**, until it is accepted
or edited. This is the tenth state, and it applies in the create form, in a reschedule proposal, and
in every generative block.

It renders as the same field or row at `--fg-3` with an inset **dashed** hairline, and it resolves to
the normal state the instant the person accepts or edits it. **It never takes the accent**: a proposal
is not one of the four accent roles, and it is certainly not what is next. No new hue, no new radius,
no new family, no glow.

Emoji proposals keep the muted foreground and inset dashed hairline inside the emoji well. The
well and its adjacent fill action have no surrounding border, and the fill action has no resting
border. A focused fill action keeps one indicator following its shape.

### A derived value is not a proposed value

**There is no eleventh state, and this is why.** A goal with linked habits derives its progress from
their real logs. That value is neither typed by the person nor proposed by the machine: it is never
accepted and never edited, it recomputes. Rendering it in `proposed` would say "the machine guessed,
confirm it", which is the opposite of "this is your real logs and you cannot type over them".

**A derived value renders exactly like a typed one**, at full weight, in normal tokens, because it is
real. Two things change instead:

1. **It carries no edit control.** The manual input for a derived value is **hidden, not disabled**. A
   goal with linked habits has one source of truth, and offering an override beside it recreates the
   drift this architecture removed. The manual input survives only where nothing is linked, for
   example "lose 5 kg", where it is the only source.
2. **The surface names what it is derived from.** A number whose origin is invisible reads as a number
   somebody typed.

### Expressing repetition without the model leaking

Creation and editing are the one-question flow below. The focal question stays editable, and the draft survives every step. Orbit replies cannot overwrite a deliberate type.

### The one-question flow

An input surface with more than one decision is a one-question flow. It shows one question at a time.

1. **Header row.** Minimum height 56. A back arrow at the start edge, absent on the first step with its 48 slot kept. Progress in the centre, drawn with `Pager` segments. A close control at the end edge. Progress has the accessible name `Passo {position} de {total}`.
2. **The block.** Orbit, the Orbit line, the question, the quick options and the free path form one group. Gaps are 16 between groups and 8 inside a group; Orbit and the Orbit line are one group. Orbit is one mascot at 48 at every width. The Orbit line is 14 (`secondary`) over 20 and fills at most one line at 360. A step has no numbered counter, only the `Pager` segments. The header row and the block share one 592 column and one 16 inline inset, so the back control starts on the start edge of the first option and the close control ends on the end edge of the last option. A disabled option states its reason once, centred under the whole option grid, 8 below it, never under one card. The block is centred on both axes in the space between the header row and the primary action. Text in the block is centred. When the keyboard opens, or the content is taller than the space, the block aligns under the header and scrolls.
3. **The question** is the step's `h1`, 22 over 28 at every width. It fills at most one line at 360, in `pt-BR` and `en`.
   On a phone 700 or less tall, such as the iPhone SE at 667, the block gaps are 8, the block padding is 8, and the quick option cards are 48 tall with 8 between them, so a step fits with no vertical scroll. A step fits with no vertical scroll at 360 by 780, 375 by 667 and 412 by 915, with the keyboard closed and the empty-submit hint shown. Onboarding shows this flow from the first frame, before the config loads.
4. **Quick options plus one free path.** A choice step has 2 to 4 quick options and exactly one free path below them. The free path is a labelled text field that takes the person's own words, plus the picker for that value: the date picker for a date, `TimeField` for a time. A quick option answers and advances in one press. Below 1024, the quick options stack in one full-width column, one card per row, 12 apart. The free path advances on its own action. Arrow keys move focus between options. Only Enter, Space or a press selects.
5. **Answered steps are skipped.** The device reads the first phrase with no network. A step whose value the phrase or an earlier answer already gave is not shown. A value that only the AI read guessed is not given: the When and time steps still show, with the guess selected in the proposed state, and one press of the primary action keeps it. Progress counts the same steps for the same phrase, online or offline. The flow never asks for a value it holds. A press on Continue never waits for the AI read: the next step opens at once, a late guess marks only an answer that the person has not touched, and no control moves when it arrives.
6. **Nothing inferred is hidden.** The last step is the summary. It shows every value, read or chosen, as a control. A press on a value opens its step, and the answer returns to the summary. A value the model inferred has the `proposed` state there.
7. **Type is a result, not a question.** A repetition makes a habit. A date, or no date, makes a task. The summary states the type first. A type the person sets on the summary is deliberate, and no later read changes it. Raw schedule enum names never render.
8. **Optional questions.** One row on the summary opens the list of optional questions. Each row is a question, shows its current answer as its value, and opens its own step. Every field of the full form has a step.
9. **Edit opens on the summary.** The person changes one value and saves, without a pass through every step.
10. **The primary action** is pinned at the bottom in the compact shell. A step may add one secondary action. It is a ghost `sm` pill before the primary in the same row, 12 apart. It appears only on a step that needs an explicit continue. It stays enabled; an empty submit shows the hint beside the field and focuses it. The sign-in email step follows `design/canvas/Orbit Entrar.dc.html` and pins no action: the email field, Continue, the `or` divider, then Google and Apple form one column of one width, the block width below 1024 and 360 from 1024, with the legal line under it. No provider sits above the field. The field, Continue, Google and Apple rest at `SIGN_IN_BUTTON_HEIGHT` (44), and the three button titles share one size: Apple's title rule at 44 keeps "Continuar com o Google" on one line at 320.
11. **Back keeps every answer.** A dismissal with answers follows the dirty-form rule in Overlay.

**The wide layout (1024 and above).** The sidebar stays and shows no create button on this surface. The block keeps the 592 cap and sits in the centre of the content column on both axes. The header row spans the 592 column. The header controls and their slots are 40, with a 48 hit target. A quick option has a minimum height of 44 and a vertical padding of 8. Orbit is 48, centred above the line, never beside the text. Quick options stay a 2 by 2 grid. The primary action sits 16 under the block, hugs its label and is at most 360 wide. A step uses the 12px shift and fade. Enter continues. Escape asks to leave when the draft is dirty. Arrows move between options and never select. Orbit also looks at the option under the pointer, behind the hover media query.

A task has no cadence corrections. When offers `Fazer em` / `Do on` and `Sem data` / `No date`.
An undated task lives in General and completes once; creation from Geral selects Task and No date.
Habit exposes only fixed repetition and count-based repetition. Tree constraints remain enforced,
and the undated branch retains repeat reminders and excludes clock reminders and avoidance settings.
Switching modes preserves their drafts. Unchanged edit hydration leaves the form clean.

The compact growing name field uses the standard 54px minimum with matching mirror/input metrics. Description follows it immediately, before emoji, understanding and proposal content, with one owned 10,000-character field. RadioRow keeps its 52px minimum: one-line content is centred as a group, while wrapped labels grow with the glyph aligned to their first line (#1607).

The date step has the question `Quando?` / `When?`, natural-language input with `In your own words` / `Escreva do seu jeito` and the existing calendar picker. The picker owns the selected date display; no ordinary selected-date sentence repeats it. Machine attribution, validation and recovery feedback remain.
The picker is labelled `Fazer em` / `Do on` for tasks and `Começar em` / `Starts on` for dated
habits. New dates use account today after its timezone is known; a caller-selected day is an
explicit prefill. Edit uses the task due date or persisted recurring start anchor, never the
recurring next-due cursor. A selected end date has an explicit clear action.

Local calendar parsing runs first and spends no message. Wording it cannot resolve goes to Orbit
automatically when online and within the allowance, debounced and cancelled on further typing.
Automatic date interpretation removes the separate Orbit date pill, its cost line, the Proposed candidate and its acceptance control.
The resolved date is written to the picker, which stays editable. While Orbit works and until the
person edits or picks a date, a subtle small face at the field's trailing edge uses muted foreground
with no fill, border or glow. While the interpretation runs, that face plays the small face read motion (Orbit's motion). This attribution keeps machine-inferred dates visibly distinct as
required by the proposed state. Offline or at the allowance, the unresolved hint and manual picker
remain. Unresolved text validates visibly on Submit and focuses the date input.
Manual selection, including the same date, clears that issue. Account,
locale, timezone, day, phrase, picker, type, schedule, end-date and form changes invalidate old
interpretations. Only automatic Orbit interpretation depends on AI capacity. Offline editing and manual picking
remain available; web saving retains its connection requirement and Android retains offline saving.

Recurrence wording in When has its own local route in English and Portuguese, independent of
interface language. Daily phrases select fixed Day 1, weekly counts select count-based Week with
the stated quantity, and named weekdays or weekdays/dias úteis select the existing weekday controls.
Weekly equivalents such as `toda semana` and `weekly` retain fixed Week 1. The entered words stay
in the input without a second summary or Orbit attribution. Repetition preserves the chosen date;
an explicit start such as `every Monday from next week` also updates the calendar anchor locally.
A task weekday without recurring wording selects its next occurrence in the account calendar;
the same weekday means the following week unless the wording explicitly says today.
True recurrence wording on a Task keeps its type and date, with one inline recovery: `To repeat, choose Habit.` /
`Para repetir, escolha Hábito.` Submit focuses the actual type group without marking the selected
Task as missing. Selecting Habit is deliberate; clearing or replacing the wording and manual date
selection also recover. This choice takes precedence over a retained General draft and keeps the
Task's current date as the start date unless the phrase supplies one. Inherited General locks keep
the child undated with the existing parent mismatch guidance and block Submit. Manual cadence
changes, form reopening and context replacement never replay an old recurrence read. Unknown
wording keeps date recovery and never guesses a cadence.

Frequency and its corrections are the steps that follow the date for a habit. The time step holds exact time, conditional end time, one reminder switch and the two reminder models. The list of optional questions holds the checklist and sub-items, avoidance and slip alerts, tags, goals, parent, end date and description. Description keeps its position straight after the title on the summary. Read-only DateRow remains a valid primitive elsewhere; editable form dates use DateField.

Rows and detail place the complete, quiet type vocabulary beneath the full-width title, with no
badge or ellipsis on type. Existing status words and parent counts remain. Rows grow with text.
The paired owners and capability audit are in `design/habit-form-surfaces.md`.

### Habit detail and controlled editing

General habits never offer Skip; dated habits keep Skip. General items are undated one-time tasks under the Task date choices. Habit frequency offers only Every and Times per, without the repeating General hint.

Habit detail opens as a concise read and completion surface: full title, plain Task/Habit type,
useful schedule and due facts, selectable stored description, one interactive checklist and existing
sub-habits. One 48px type-aware pencil, Edit habit or Edit task, opens the existing complete editor.
The reading title and emoji have no separate edit action. Description preserves its source and line
breaks, remains selectable and keeps Copy description. The full detail description stays directly
visible without an expand or collapse control. Checklist labels wrap in full without a line
limit; no readable label carries a disclosure arrow. The body and its separate checkbox perform the
same immediate completion action exactly once. Uncheck all remains immediate, with the existing
last-item log question. Clear checklist is a structural draft action in the editor.

The existing full form owns every setting, checklist structure and reorder, and goal/tag selection.
Typing, blur, mode changes, reorder, remove, duplicate and clear stay local until Save. Native text
is published to that local draft as it is typed, so moving or saving a focused row cannot lose it.
Stable local keys keep its text, checked state and focus together without adding a wire ID. Web
retains keyboard drag; Android retains named Move up/down controls with disabled boundary actions.

Save sends one ordinary update with requested core fields, ordered checked-state checklist and
optional goal/tag associations. Unloaded untouched relationships remain omitted; an explicit empty
selection clears them. Pending Save retains its label and prevents repeated submissions or dismissal.
A rejection retains the draft and persistent error. An uncertain submission retains the draft and
states uncertainty while requesting fresh supported readback; optimistic content is not persistence
proof. Android accepts the existing queue result as waiting to sync, with the persistent queue notice,
and calls the confirmed-save callback only for a confirmed result. Account or habit replacement
invalidates the draft and late completion callbacks. Cancel and dirty dismissal discard only the
habit draft; an uncertain result never uses the categorical unsaved body.

Shared tag creation, editing and deletion, template saving and separately intentional object creation
remain explicit independent management. A new suggested tag opens its editor and requires Add;
selection does not silently create it. Habit Cancel does not reverse independently committed objects.
The More details read disclosure retains statistics, reminders, linked-goal navigation, cadence and
end-date facts, and month history with its loading/error/navigation behavior. The activity strip,
contextual Orbit, explicit rescue proposal, sub-habit actions, navigation and delete retain their own
owners. The paired surface and preservation ledger is in `design/habit-form-surfaces.md`.

The complete editor places Parent habit / Hábito principal with tags and goals inside More details.
Its ListRow opens the existing radio picker without an immediate-move action. Exact No parent
(top level) / Sem hábito principal (nível raiz) remains an explicit local choice. Closing the
picker retains that choice; outer Cancel discards it and the single outer Save owns persistence.
Unknown parent reads never imply root. A complete current-account destination inventory includes
eligible completed items, with existing validity reasons, loading and retry. The chosen parent and
existing children constrain final General; selecting root removes only the former-parent constraint.
The editor retains type-first composition, independent object-management boundaries and native
queued wording. Uncertain Save retains the draft and verifies authoritative readback before retry.

### Surfaces that no longer exist

Designing any of these is the defect, not the omission.

- **The `/insights` route.** Its figures fold into **Progresso**, at most four of them, each answering one question and built from `StatTile`, `ProgressBar` and `ProgressRing`. One granted bar chart shows the shape of the month window above those figures. The streak surface is itself no longer a destination, so it cannot receive them.

**One chart.** Neutral bars per day show completion in Progresso and the conversation. This grants one `BarChart`, not a chart gallery.
- **The retrospective's empty, locked and no-data screens.** It is an event now, so they are
  unreachable.
- **Six of the seven celebration overlays.** One component, four triggers: a streak milestone, a goal
  completing, a level up, and everything due today being done. Individual habit completions never
  receive a celebration. The first confirmed completion that extends today's account streak by one
  earns a daily streak moment in the same non-blocking shell notice slot. It counts from the previous
  streak to the new number beside the Orbit logo, then dismisses itself after 2500ms. It appears at most
  once per local day, including across reloads, and never for a past-day log, an undo, a slip on a
  habit to avoid, or an unchanged streak. A milestone uses the existing milestone panel instead.
- **The separate onboarding, tour, feature guide and push prompt.** One system.
- **A create-goal entry in navigation.** A goal is created from a habit, or by asking.
- **The desktop stats rail.** Progresso owns the question it was answering.
- **The narrow conversation beside a destination.** Orbit replaces the content column on wide web.
- **The social layer, the colour-scheme picker and AI memory**, per the deletions already decided.
- **The persistent reminder.** Perfil has no switch for an ongoing Android notification with the
  streak and today's progress, and no platform replaces it.

## Identity & anchor (locked)

Orbit is a **spacious, near-black habit tracker with exactly one accent**. Space is the primary hierarchy device. Where a surface step or a hairline would separate two things, use space first.

Identity comes from two things and nothing else:

1. **Orbit, the mascot.** Orbit is the logo, the app icon and the face of the AI.
2. **Progress rings and rounded-square habit checks.**

There is no second character and no separate AI glyph.

**Orbit is a filled planet with two vertical pill eyes, one orbital ring and one moon.** The planet and the ring are `--fg-1`. The eyes are `--bg`. The ring passes behind the planet at the top and in front of it at the bottom. Where the ring crosses in front of the planet, it has an outline in the colour of the surface behind the mascot. That outline is clipped to the planet disc, so the ring ends stay clean. The app draws it as a cut-out of the planet, not as a paint, so it always shows the real surface behind the mascot: the canvas, a card, a sheet, a hover fill or a pill. No call site passes a surface colour. The moon has no outline. A filled planet is deliberately not the ProgressRing shape, so the logo cannot read as a completion percentage. **The moon carries `--primary`, and that is the only non-state use of the accent in the whole system.** Mood shows through the eyes only. Orbit has no mouth and no eyebrows. Orbit never shows a sad, angry or disappointed face.

**`design/brand/README.md` is authoritative for the assets.** This section describes how Orbit is used, not how the files are built.

**There is one mark.** The hollow ring mark and the separate AI glyph are retired. No surface draws them.

**Sizes are enumerated.** The size is the drawn width. The height follows the 7:5 box. The live mascot renders at 48, 96 and 128. 48 is a flow step, the Orbit line on a destination root and a shell notice; Progresso is the one destination root that draws Orbit at 96, or 128 at 1024 and above, centred above its line. 96 is an empty state and a full-surface error in the compact shell. 128 is the same surfaces at 1024 and above, and the result dialog at every width. 96 is also the Orbit of the prompt sheet at every width, and 48 is its Orbit in a window less than 624 tall. A prompt sheet with extra content draws that 48 in its header row in a window 700 or less tall. The live face needs each eye at least 2px wide, so it never renders below 40. From 16 to 24 the mark is the small static face. Export sizes stay 16, 48, 128 and 512.

**The small face read motion.** The live rig needs 40px or more, so the 16 to 24 face has its own motion, built in the same geometry module from its drawn paths (`orbitSmallFaceFrame`). While an Orbit read that its control started runs, the moon orbits the ring once per ring turn (900) and passes behind the planet, the ring tilts at most 5 degrees each side of rest on the idle loop's tilt period, and the eyes blink at once and then at the blink interval. The planet does not move. The drawn ring reaches the edges of the drawing box, so the ring tilts only as far as the box allows, and at the two ends of the ring the moon moves in toward the planet. The whole ring and the whole moon stay inside the box, the moon stays on the ring band, and the box never clips either. Each read starts at the drawn face, and the face returns to it when the read ends or fails. While the read motion runs, the control keeps its label, its size and its busy state, and draws no skeleton face. Under reduced motion or with `Orbit em movimento` off, the face stays still, and the control keeps its busy state and takes the still skeleton tone (`SkeletonFace`), as every other waiting control does.

**One drawing per tier.** `OrbitMascot` draws the live rig at 48, 96 and 128, and the small static face at 16, 20 and 24, on web and Android. One geometry module in `packages/shared` owns the paths. Consumers centre the drawing in their row, chip, button or header, without local offsets. Hoje's completed-day state shows Orbit at 96 in the happy state. The Orbit line on Hoje, for the AI summary and for the proactive line, draws the live rig at 48. The streak notice shows Orbit at 48 in the happy state, still, because the figure owns the motion there.

**The wordmark** is Space Grotesk 600 in natural case, `-0.02em`, `--fg-1`, carrying `translate="no"`. The mark of the lockup is the small static face. The horizontal lockup is a 28px mark, a 12px gap and a 22px wordmark. **The 28 measures the mark and the 12 separates ink from ink, never bounding boxes.** The 1024 art carries wide empty margin, so a literal 28 box draws ink about 8px tall beside a 15.4px cap height and the word swamps the mark; sized on the ink the mark stands 15.04px and the two read as one lockup. The lockup asset's viewBox is its ink, so clear space is the consumer's to add.

It does **not** come from a background gradient, a glow, decorative background orbit arcs, a texture, or a glass material. Hierarchy is bought with space first, then size, weight, and contrast. A surface step or a hairline is the last resort.

**Warmth has exactly one source: Orbit.** There is no warm palette, no texture and no illustration set. Orbit is one character in five states. It has no props, no costumes, no scenes and no second character. If a surface feels cold, the answer is space, type and Orbit's line.

### Orbit's states

Orbit shows one state at a time. The state is exposed as `data-orbit-state`.

| State | Eyes | Fires when | Ends when |
|---|---|---|---|
| Parado | pills, with a blink | default | another state fires |
| Olhando | pills, moved toward a control | a field has focus, the person types, or a pointer or keyboard focus is on an option | blur, or pointer exit |
| Pensando | pills, raised | a model call runs, or a local read runs for more than 300ms | the answer arrives or fails |
| Feliz | two upward arcs | something was created or finished: the result dialog, the four celebration triggers, the prompt sheet of a milestone, the completed day | the surface closes |
| Descansando | two closed lines | the AI is unavailable on an AI surface: offline, or at the message limit | the AI returns |

Priority when two apply: Descansando, Pensando, Feliz, Olhando, Parado.
Orbit is never Descansando on a surface that still works without the AI. Orbit is never Feliz after a miss, on an error, on a destructive confirmation or on a paywall. After a miss Orbit is Parado.
Orbit does not appear inside a destructive confirmation or a step-up.
The eyes widen through the ring turn. That is not a state.

The four celebration triggers are a streak milestone, a goal completing, a level up, and everything due today being done.

**Quiet decoration is still decoration.** A softened glow, a 0.03-opacity texture, a "subtle" mesh gradient, and a barely-there blur are the same violation as the loud version.

**"Design" means UX and accessibility, not appearance.** Do not read this document as a skin.

**Finish it or delete it. Nothing stays at 60%.**

**Wire names.** Old clients and the API read these names, and a person never sees them. They keep their spelling: `proactiveAstraEnabled`, `hasTriedAstra`, `/api/profile/proactive-astra`, `ASTRA_BLOCK_*`, the `setProactiveAstra` offline mutation, `IssuedAstraBlocks`, the `astra_*` flags, the `astra_proactive_item_*` events, `aggregate:astra_ai`, the `set_proactive_astra` MCP tool, and the design files `design/canvas/Orbit Astra Conversation.dc.html` and `design/canvas/Orbit Astra Ideas.md`.

## Tokens

Canonical CSS lives in `apps/web/app/globals.css`; the mobile equivalent is `createTokensV2` in `apps/mobile/lib/theme.ts`; shared ramp data in `packages/shared/src/theme/`.

**OKLCH is the derivation space. Hex and `rgba()` are the authored notation.** Derive every value in OKLCH, then write the resolved hex or `rgba()` into the token source. Never author an `oklch()` literal in a shared token or a mobile style: `@react-native/normalize-colors` parses `hex`, `rgb`, `rgba`, `hsl`, `hsla` and `hwb`, and has **no `oklch` branch**, so an `oklch()` token is a runtime failure on Android and breaks the parity contract.

**A token carrying alpha cannot be contrast-checked on its own.** Its rendered value depends on what sits behind it. Every alpha token below therefore records the hex it resolves to over the canvas, and any surface that can sit over arbitrary content is authored **opaque**.

### Type

- Families: `--font-sans` **Geist Sans** (UI), `--font-display` **Space Grotesk** (display numerals and hero), `--font-mono` **Geist Mono** (meta and tabular numerals).
- Weights loaded: Geist Sans 400/500/600 · Space Grotesk 500/600 · Geist Mono 400/500. Any other weight is a bug, not a rendering.
- Scale: `--fs-xs 12 / sm 14 / base 16 / md 17 / lg 20 / xl 22 / 2xl 28 / 3xl 34 / 4xl 44 / 5xl 60`.
- **Size floors:** long-form body 16, inputs and menus 14, captions 12. Nothing renders below 12 (see Bans). Below 18, stay at weight 400 or above; weights under 300 do not exist in this system.
- **Emphasis within a role is one weight step up, never a size change.**
- Line-height by role: display 1.05 / heading 1.15 to 1.2 / row 1.35 / body 1.55 / meta 1.4. Unitless values only. **Anything that wraps to 3 or more lines takes at least 1.4**, even in a height-constrained row.
- **Tracking is size-specific.** Large display text takes negative tracking; body sits at 0; small uppercase labels take positive tracking. A single `letter-spacing` value across the scale is wrong somewhere.
- **`font-synthesis: none` on the document root.** Verify first that every required weight loads, because disabling synthesis must never erase emphasis.
- **Apply `-webkit-font-smoothing: antialiased` and `-moz-osx-font-smoothing: grayscale` once on the root**, never per component. Web only.
- Express a typographic feature through its dedicated CSS property, never the raw axis or feature tag: `font-weight` not `font-variation-settings: "wght"`, `font-variant-numeric: tabular-nums` not `font-feature-settings: "tnum" 1`.
- **`text-box: trim-both cap alphabetic` on badges, chips and pill labels**, so text sits optically centred rather than low. Progressive enhancement; unsupported browsers keep the default leading. Web only.
- **Light text on a dark surface is compensated on three axes**: add `0.01em` tracking, add `0.05` to the line-height, and add one weight step where the face needs it. This is the legibility check that the maximum-contrast target requires, and it answers the halation risk the direction ADR recorded.

**There is no serif.** D68 decision 9 resolves to "cut". Three families is the whole system.
A warm surface gets its warmth from space, size and the mark, never from a second face.

### Spacing (base 4)

**The scale is these ten values and nothing else**:

```
0  4  8  12  16  24  32  48  64  96
```

It drops 20, 28, 40 and 56, which are the values the 1,436 existing violations cluster around, so there is less to choose wrongly between, and its jumps widen at the top to serve the spacious direction.

**The rule the values satisfy: the gap between two groups is at least 2x the gap within a group.** 8 inside a group means 16 or more between groups. Uniform gaps everywhere are the tell of no decision. This is the mechanical grounding the scale has.

**12 and 24 survive** because those are the measured control clearances below.

**Shared padding contract.** `packages/shared/src/theme/spacing.json` owns the existing scale
and its role aliases. Both platforms read `SPACING` and `PADDING` from `@orbit/shared/theme`.
Web's generated `spacing.css` exposes the same aliases to Tailwind and plain CSS. Regenerate it
with `npm run spacing:generate -w @orbit/eslint-rules`; `spacing:check` rejects drift and off-scale
CSS padding or margins across the complete source tree. `local/spacing-scale` rejects off-scale
style literals, including style factories and conditional values, without a violation baseline.

| role | shared alias | scale token | value |
|---|---|---|---|
| screen gutter, inside the centred content column at every width | `PADDING.screenGutter` | `SPACING.s16` | 16 |
| card and panel inner padding | `PADDING.cardInset` | `SPACING.s24` | 24 |
| drawn compact records: goal cards, achievement cards, StatTile, allowance card and Ideas actions | `PADDING.recordInset` | `SPACING.s16` | 16 |
| section title to content | `PADDING.sectionTitleGap` | `SPACING.s12` | 12 |
| sections on Hoje and Calendário | `PADDING.sectionGap` | `SPACING.s24` | 24 |
| sections on Progresso and Perfil | `PADDING.sectionStackGap` | `SPACING.s32` | 32 |
| list row inline / block padding | `PADDING.rowInline` / `PADDING.rowBlock` | `SPACING.s16` / `SPACING.s12` | 16 / 12 |
| sheet body inline / top / bottom | `PADDING.sheetInline` / `PADDING.sheetTop` / `PADDING.sheetBottom` | `SPACING.s24` / `SPACING.s8` / `SPACING.s24` | 24 / 8 / 24 |
| sheet header top / inline / bottom | `PADDING.sheetHeaderTop` / `PADDING.sheetInline` / `PADDING.sheetHeaderBottom` | `SPACING.s16` / `SPACING.s24` / `SPACING.s8` | 16 / 24 / 8 |
| sheet footer top / inline / bottom | `PADDING.sheetFooterTop` / `PADDING.sheetInline` / `PADDING.sheetBottom` | `SPACING.s16` / `SPACING.s24` / `SPACING.s24` | 16 / 24 / 24 |

These roles preserve the granted Hoje, Calendário, Progresso and Perfil drawings rather than
enlarging every compact record to the panel inset. A padded column owns its gutter once; a
column-placed ListRow shares that content edge and extends only its interaction fill. Sheet
callers leave the outer content inset to the primitive; the stepped date-grid adapter remains
defined in Overlay. Safe areas and scroll clearance are added by their platform owners.
The proactive line's gap to the Hoje date row follows text enlargement: `PADDING.sectionGap`
times Android font scale or web root text scale. Its 16px outer gutter and 8px minimum fill
inset stay fixed. This web text-scale adapter converts the shared pixel value with the ratio
of `1rem` to the 16px default text size; it does not redefine the shared spacing scale.
Habit-family panels are unpadded wrappers in the Hoje drawing; their body and trailing controls
own the inset, so the wrapper does not add the panel inset again.

| between | clearance |
|---|---|
| adjacent bordered or filled controls | 12 |
| around borderless text and icon controls | 24 |
| unrelated control groups | 24 or more, and at least 2x the intra-group gap |

A spacing value outside the chosen set is a defect. The set is enumerated rather than described as "a multiple of 4" because a machine has to check it.

Negative values are legal only at the negation of a scale step, and only where a negative offset is genuinely the layout.

**What the scale governs:** `margin` and `padding` (every side, every logical and React Native variant), `gap` / `rowGap` / `columnGap`, and the positional insets. It governs them in a Tailwind utility, a Tailwind arbitrary value, a JSX inline `style={{ }}` object, and a React Native `StyleSheet.create` object.

**What the scale does not govern:** `width` and `height`. Those are component dimensions and answer to the primitives kit.

Mechanics: use a flex or grid container with `gap-*`. **Never `space-x-*` / `space-y-*`, and never a margin for sibling spacing.**

**The named exemptions, these three and nothing else:**

| name | what it covers | why |
|---|---|---|
| `pill-button-geometry` | the locked size table in `packages/shared/src/theme/button.ts` | A primitive's internal geometry, frozen as shared data. **The exemption is scoped to that one file.** |
| `hairline-inset` | `±1` on a positional inset only | Aligning to a 1px hairline is a rendering fact, not a spacing decision. |
| `explicit-allow` | values passed to the rule's `allow` option | The loud escape hatch. Adding one is a diff to the lint config. |

**Units: px everywhere, for parity.** React Native has no `rem`. Two web-only exceptions are sanctioned platform adapters: media-query breakpoints and the `max-width` of a text container may use `rem`, so both respond to the reader's base font size.

### Dark mode (the primary theme, byte-exact)

Every value is derived in OKLCH against the canvas and measured. Do not eyeball a replacement.

```
--bg              #09090B                     /* canvas. oklch(0.141 0.004 285.8). White on it 19.90:1 */
--bg-card         rgba(250,250,250,0.04)      /* THE card -> #131315 */
--bg-field        rgba(250,250,250,0.06)      /* field, OTP fill -> #171719 */
--bg-well         rgba(250,250,250,0.08)      /* emoji wells, icon squares -> #1C1C1E */
--bg-elev         #1C1C1E                     /* OPAQUE. Overlay panel, menus, popovers */
--bg-elev-2       rgba(250,250,250,0.12)      /* the highest inline step -> #262628 */
--bg-hover        rgba(250,250,250,0.13)      /* THE hover surface -> #28282A. 1.26:1 against the resting card */
--bg-row-action   #09090B                    /* opaque action feedback on a lit row; preserves status-bad contrast */
--bg-hover-opaque rgba(250,250,250,0.13)      /* overlay on an opaque control -> #39393B over elev. 1.477:1 step */
--bg-sunk         rgba(0,0,0,0.28)            /* recessed wells -> #060608 */
--hairline        rgba(255,255,255,0.08)      /* separator: divides content */
--border-control  #6E6E72                     /* control boundary: at least 3:1 on field and canvas */
--hairline-ghost  rgba(255,255,255,0.10)
--hairline-strong rgba(255,255,255,0.16)
--fg-1 #F4F4F6   /* 18.11:1 */   --fg-2 #C9C9CC   /* 12.04:1 */
--fg-3 #8F8F93   /*  6.18:1 */   --fg-4 #5D5D60   /*  3.03:1, clears the 3:1 non-text floor */
--track-empty     #8B8B8E                     /* empty UI track. 3.001:1 on card-child hover inside a sheet */
--primary         #C4530F                     /* fill and graphic ONLY. hue 45. White on it clears 4.5 */
--primary-soft    #C85716                     /* accent TEXT on the canvas */
--primary-text    #ED773E                     /* accent TEXT on raised surfaces. 4.518:1 on card-child hover */
--primary-pressed #A24716                     /* the fill, 16% toward the canvas */
--primary-hover   #B74E12                     /* the fill, 6% toward the canvas. It DARKENS, see below */
--primary-rgb     196,83,15
--primary-dim     #261611                     /* the fill at 18% over the canvas */
--fg-on-primary   #FFFFFF                     /* always white: the fill is dark in both modes */
--status-done     var(--fg-1)                 /* UNBOUND from the accent. The brightest neutral */
--status-empty    var(--track-empty)          /* ring track. 3.001:1 on the worst surface */
--status-frozen   var(--fg-2)                 /* NEUTRAL. See the note below */
--status-overdue  #FE9A00                     /* 9.32:1, hue 65.4 */
--status-bad      #FB2C36                     /* 5.23:1, hue 25.4 */
--status-bad-text #FF7970                     /* 4.51:1 on an elevated menu-item hover, hue 25.8 */
--fg-on-bad       #020618      --fg-on-overdue #020618
--selection-bg    the fill at alpha 0.32
--scrim           rgba(0,0,0,0.55)            /* THE overlay backdrop. Theme-independent */
```

**The accent fill darkens on hover, and it has to.** `--primary-hover` was `#CD6939`, the fill mixed
12 percent toward white. White on `#CD6939` is **3.70:1**, under the 4.5 text
floor, on the primary button, which always carries a white label. The fill itself is only **4.57:1**
with white, so there is no headroom to lighten it by any amount. The hover therefore moves the other
way, `#B74E12`, and the ladder reads monotonically: rest **4.57**, hover **5.11**, pressed **6.09**.
The hover step must preserve the 4.5 text floor.

**The canvas is near-black, not pure black.** `#09090B` is the measured Pierre value; Linear sits at `#08090a`. White on `#09090B` is 19.90:1 against 21.00:1 on pure black, so the contrast cost is 5% and the halation cost is real. Maximum contrast is a floor plus a legibility check, never "as much as possible".

**The neutral ramp is effectively hueless and stays that way.** Every neutral carries chroma at or below 0.006, which is below the nameable threshold, and holds one hue end to end. A ramp that does not lean on the accent hue does not have to be re-derived the next time the accent moves, so an accent change does not force a neutral-ramp change.

**`--status-frozen` is retired as a hue.** The old `#00D3F3` sits 12.0 degrees from the new accent, inside the 15-degree band where two hues read as one colour, so streak-freeze and done would have looked like the same state. **Frozen renders as a neutral chip plus the snowflake glyph, on a DAY and never on a habit.** This removes a colour from the system, and the no-colour-only rule already required the glyph.

**`--status-done` is the second status neutralised, on the same precedent.** It was `var(--primary)`, so the brand colour and the completed state were one byte. Three rules in this document already forbade that: derivation rule 6's 15-degree separation, the accent note's "a static element rendered in the accent is as misleading as an interactive one rendered neutral", and "fill exactly one action per view", which a six-habit list with four done broke six times over. **Done renders with `--fg-1` fill and a check; habit rows use the rounded-square check.** The neutral status ranking is done `--fg-1`, frozen `--fg-2`, skip `--fg-3`, empty `--track-empty`, so all four neutral statuses can share one column and stay distinguishable.

### Light mode (MANDATORY, ships with every surface)

Light is first-class and dark is primary. After the scheme collapse the matrix is **two variants**.

Orbit in light mode: the planet and the ring are `--fg-1`, the eyes are `--bg`, and the moon keeps `--primary`.

```
--bg #FAFAFA · --bg-card #FFFFFF (opaque white cards) · --bg-elev #FFFFFF · --bg-elev-2 #FFFFFF
--bg-field #FFFFFF · --bg-well rgba(9,9,11,0.04)
--bg-sunk rgba(9,9,11,0.04)
--bg-hover rgba(9,9,11,0.11) /* #E4E4E4 over white, 1.271:1 step; #DFDFE0 over canvas, 1.276:1 step */
--bg-row-action #FFFFFF /* opaque action feedback on a lit row; preserves status-bad contrast */
--bg-hover-opaque rgba(9,9,11,0.11) /* overlay on an opaque control -> #E4E4E4 over white. 1.271:1 step */
--status-done var(--fg-1) · empty var(--track-empty) · frozen var(--fg-2)
--status-overdue #7D5700   /* 6.219:1 on canvas, 4.510:1 on well hover. White on it 6.491:1 */
--status-bad     #E7000B   /* 4.57:1 on #FAFAFA, hue 28.5 */
--status-bad-text #C00000  /* 4.502:1 on well hover, 5.407:1 on a status-bad tint inside a card */
--fg-on-bad      #FFFFFF   /* 4.77:1 on the fill */
--fg-on-overdue  #FFFFFF   /* 6.491:1 on the fill */
--hairline rgba(9,9,11,0.08) · --border-control #89898D
--hairline-ghost rgba(9,9,11,0.10) · --hairline-strong rgba(9,9,11,0.16)
--fg-1 #1A1A1D  /* 16.64:1 */   --fg-2 #424247  /*  9.57:1 */
--fg-3 #68686D  /*  5.31:1 */   --fg-4 #89898D  /*  3.34:1 */
--track-empty    #7E7E82   /* empty UI track. 3.036:1 on canvas hover */
--primary        #C4530F   /* light mode takes the SAME dark fill, with white on it */
--primary-soft   #C15109   /* derived against #FAFAFA, not against the canvas */
--primary-text   #A63A00   /* accent text on raised surfaces. 4.522:1 on well hover */
--primary-dim    #F4DDD3   /* the fill at 18% over #FAFAFA. fg-1 on it 13.34:1, fg-2 7.67:1 */
--fg-on-primary  #FFFFFF
--selection-bg   the fill at alpha 0.18
```

**Only `--primary-dim` moves. `--primary`, `--primary-pressed`, `--primary-hover` and
`--fg-on-primary` are mode-independent**, because the fill is dark and its label is white in both
variants, so nothing about a white page changes how that button should darken. `--primary-dim` is
different in kind: it is a mix **with the canvas**, so leaving it unrepointed gave light mode the
dark-mode value `#261611`, a near-black wash painted onto a white card.
A selected `PlanCard` must use the light-mode value.

**The two status hues darken in light mode to clear their reachable surfaces.** The
fill and graphic token `--status-bad` uses `#E7000B`; its text role uses `#C00000`.
`--status-overdue` and its text role use `#7D5700`. Their light text values are derived by
lowering only OKLCH lightness with constant source hue and chroma, then gamut-clamping and
rounding to sRGB bytes. The resulting overdue hue is 79.2 degrees, 34.4 degrees from the
44.8-degree fill accent; destructive text is 29.2 degrees, 15.6 degrees from that accent.
Both clear derivation rule 6. Light `--fg-on-overdue` is `#FFFFFF`, which measures
6.491:1 on the overdue fill.

### Measured contrast, with the remaining limits closed

Contrast is measured against every reachable surface in the ladder, including raised surfaces. The widget card and widget well are the flattened surfaces produced by
`apps/mobile/scripts/generate-widget-colors.ts`. `text` uses the 4.5 floor and `graphic` uses 3.0.
Every scope below is derived from those floors and the measured ratios.

<!-- surface-scope:start -->
| on | role | scope | canvas | card | field | well | elev-2 | hover | overlay | widget card | widget well |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| dark `--fg-1` | text + graphic | text: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well; graphic: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well | 18.112 | 16.893 | 16.298 | 15.490 | 13.751 | 13.395 | 15.490 | 16.893 | 15.321 |
| light `--fg-1` | text + graphic | text: canvas, card, well, hover, widget card, widget well; graphic: canvas, card, well, hover, widget card, widget well | 16.636 | 17.364 | - | 15.236 | - | 13.038 | - | 17.364 | 15.383 |
| dark `--fg-2` | text + graphic | text: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well; graphic: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well | 12.042 | 11.231 | 10.835 | 10.298 | 9.142 | 8.906 | 10.298 | 11.231 | 10.186 |
| light `--fg-2` | text + graphic | text: canvas, card, well, hover, widget card, widget well; graphic: canvas, card, well, hover, widget card, widget well | 9.572 | 9.991 | - | 8.767 | - | 7.502 | - | 9.991 | 8.851 |
| dark `--fg-3` | text + graphic | text: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well; graphic: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well | 6.175 | 5.760 | 5.557 | 5.281 | 4.688 | 4.567 | 5.281 | 5.760 | 5.224 |
| light `--fg-3` | text + graphic | text: canvas, card, well, widget card, widget well; graphic: canvas, card, well, hover, widget card, widget well | 5.309 | 5.542 | - | 4.863 | - | 4.161 | - | 5.542 | 4.909 |
| dark `--fg-4` | graphic | graphic: canvas | 3.032 | 2.828 | 2.728 | 2.593 | 2.302 | 2.242 | 2.593 | 2.828 | 2.565 |
| light `--fg-4` | graphic | graphic: canvas, card, well, widget card, widget well | 3.338 | 3.485 | - | 3.058 | - | 2.617 | - | 3.485 | 3.087 |
| dark `--track-empty` | graphic | graphic: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well | 5.856 | 5.462 | 5.270 | 5.008 | 4.446 | 4.331 | 5.008 | 5.462 | 4.954 |
| light `--track-empty` | graphic | graphic: canvas, card, well, hover, widget card, widget well | 3.874 | 4.043 | - | 3.548 | - | 3.036 | - | 4.043 | 3.582 |
| dark `--primary-soft` | text | text: canvas | 4.577 | 4.269 | 4.118 | 3.914 | 3.475 | 3.385 | 3.914 | 4.269 | 3.871 |
| light `--primary-soft` | text | text: canvas, card, widget card | 4.523 | 4.721 | - | 4.142 | - | 3.545 | - | 4.721 | 4.182 |
| dark `--primary-text` | text | text: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well | 6.925 | 6.459 | 6.231 | 5.922 | 5.257 | 5.121 | 5.922 | 6.459 | 5.858 |
| light `--primary-text` | text | text: canvas, card, well, hover, widget card, widget well | 6.235 | 6.508 | - | 5.711 | - | 4.887 | - | 6.508 | 5.766 |
| dark `--status-bad-text` | text | text: canvas, card, field, well, elev-2, hover, overlay, widget card, widget well | 7.788 | 7.264 | 7.008 | 6.661 | 5.913 | 5.760 | 6.661 | 7.264 | 6.588 |
| light `--status-bad-text` | text | text: canvas, card, well, hover, widget card, widget well | 6.207 | 6.479 | - | 5.685 | - | 4.865 | - | 6.479 | 5.740 |
<!-- surface-scope:end -->

**Contrast of Orbit's moon.** The moon is `--primary` (`#C4530F`) in both modes. It crosses `--bg`, `--bg-card`, `--bg-elev` and the planet (`--fg-1`). Measured contrast, each at least 3:1:

| mode | `--bg` | `--bg-card` | `--bg-elev` | planet `--fg-1` |
|---|---:|---:|---:|---:|
| dark | 4.350 | 4.057 | 3.720 | 4.164 |
| light | 4.382 | 4.574 | 4.574 | 3.796 |

**`--primary-soft` is canvas only, and that closes its row by role.** Use
`--primary-text` for rationed accent text on a card, field, well, elevated panel or hover fill.
The light `#A63A00` value measures 4.522:1 on its worst stack, well hover. Where accent is not
deliberately rationed, emphasis on a raised surface stays a weight step rather than a hue.

**Contrast rule: light overdue text.** `#7D5700` measures 6.219:1 on the canvas,
6.491:1 on the card, 5.696:1 on the well, 4.874:1 on canvas hover and 4.510:1 on well hover.
It clears 5.750:1 on the widget well and 5.407:1 on the 10 percent overdue tint used by
session-expiry warnings. Overdue text keeps its amber role under hover and press.

**Contrast rule: `--status-bad-text` on every surface its consumers reach.** The fill and
graphic token stays `#FB2C36` dark and `#E7000B` light. Dark text uses `#FF7970`, which measures
4.511:1 on the pressed destructive menu item over `--bg-elev`. Light text uses `#C00000`, which
measures 4.502:1 on well hover and 5.407:1 on the 10.2 percent `--status-bad` warning tint inside
a card. Destructive labels keep their red role under hover and press.

**Light accent and status text are solved at the token.** Lower only the source OKLCH L
channel, retain source hue and chroma, then gamut-clamp and byte-round. The first passing
bytes are `#A63A00`, `#7D5700` and `#C00000`; their immediately preceding bytes `#A63B00`,
`#7E5700` and `#C10000` measure 4.494:1, 4.489:1 and 4.465:1 on well hover. The shared tests
cover canvas, card and well at rest; canvas, card, well, overlay, replacement and card-child
hover; selection over canvas and card; and the widget card and well.

The roles split at language: words such as labels, errors and helper lines use
`--status-bad-text`; surfaces, borders, rings and non-language glyphs use `--status-bad`. When one
component contains both, its glyph and words take separate colors. The shared theme test inventories
every direct fill-token reference and asserts the mixed warning glyphs take an explicit fill role, so
a new text consumer cannot silently reuse the fill role and a glyph cannot inherit the text role.

**Contrast rule: `--fg-4` is an empty graphic only on the canvas, dark and light.** `--fg-4` measured 2.24 to 2.84 across dark raised surfaces and 2.94 on light hover, below
the 3.0 non-text floor. `--fg-4` stays unchanged; use the dedicated `--track-empty`
neutral, derived at constant OKLCH hue and chroma from `--fg-4` in each mode. Consumers also reach a hover child
inside a card and selection tint over both the canvas and a card. DayCell owns the selection
tint and a single circular position ring; the full-column calendar slot paints nothing.

Dark `#8B8B8E` measures 5.856 on canvas, 5.462 on card, 5.008 on well or overlay, 4.331 on a
replacement hover, 3.821 on a hover child inside a card, 3.001 on a card-child hover inside a sheet,
4.188 on selection over canvas, 3.847 on selection over card, 5.462 on the widget card and 4.954
on the widget well. Light `#7E7E82`
measures 3.874 on canvas, 4.043 on card or overlay, 3.548 on well, 3.036 on replacement hover,
3.180 on a hover child inside a card, 3.052 on selection over canvas, 3.169 on selection over card,
4.043 on the widget card and 3.582 on the widget well. It is the first rounded byte along the
constant OKLCH hue and chroma of `#7F7F83` that clears the stronger light canvas hover.
No empty-track consumer sits on `--bg-field`
or `--bg-elev-2`, and none combines selection with a well, so those candidate stacks are
unreachable rather than derivation inputs. `--status-empty` resolves through the empty-track role
at rest and under hover.
The five-step card ranking remains distinct: dark 16.89, 11.23, 5.76, 5.46 and 2.83; light 17.36,
9.99, 5.54, 4.04 and 3.48 for done, frozen, skip, empty and `--fg-4`.

**Contrast rule: `--fg-3` on a hovered surface, dark.** `--bg-hover` uses alpha 0.13. The text floor and hover-step floor bound it from opposite sides:

| alpha | hover surface | step above `--bg-card` | `--fg-3` on it |
|---|---|---|---|
| 0.14 | `#2B2B2C` | 1.312 | **4.39**, under the 4.5 text floor |
| **0.13** | **`#28282A`** | **1.261** | **4.57** |
| 0.12 | `#262628` | **1.229**, under the 1.25 hover-step rule below | 4.69 |

**Contrast rule: light hover foregrounds.** The ink overlay uses alpha 0.11. Supporting text on interactive rows takes `--fg-2`; it measures 7.502:1 over the canvas and 7.858:1 over white. `--fg-3` measures 4.161:1 and 4.358:1 on those fills, below the text floor. Only `--fg-3` is promoted to `--fg-2` under a light hover or press. Accent and status text keep their own colour because their light values clear 4.5:1 on every light hover stack. Hover fills sit below text and graphics.

**Three hover stacks exist, and they measure differently. Read the paint order, not the token.**

1. **Replacement, the normal case.** One element carries `--bg-card` at rest and `--bg-hover` on
   hover. CSS `background-color` and React Native `backgroundColor` swap the value; neither
   composites. The stack is `--bg` under `--bg-hover`, `#28282A`, and `--fg-3` measures **4.57**.
2. **Row overlay over its resting card.** A hover child painted inside a card wrapper composites:
   `--bg` under `--bg-card` under `--bg-hover`, `#313133`. `--fg-3` measures **4.03** there and does
   NOT clear the text floor. The unread notification row uses this stack on both platforms: the
   wrapper carries `--bg-card` and its full-row overlay paints hover, press and focus, including
   behind the independent delete control.

3. **Layer over an opaque control.** Keep the resting fill and composite `--bg-hover-opaque`
   (`bgHoverOpaque` on Android) above it. Dark uses the existing hover value, alpha 0.13 over
   `--bg-elev`, resolving to `#39393B` with a **1.477:1** hover step. Light uses ink alpha 0.11
   over white, resolving to `#E4E4E4` with a **1.271:1** step. Alpha 0.10 rounds to `#E6E6E7`
   and measures only 1.247:1. Text on the opaque hover layer takes `--fg-2` or lighter:
   `--fg-2` measures **6.974:1 dark** and **7.858:1 light**; dark `--fg-3` falls below 4.5.

**On a hover child inside a card, supporting text is `--fg-2` or lighter.** `--fg-2` measures 7.86 on that
stack, `--fg-1` 11.82. The unread notification row obeys this with a full-row overlay. Under keyboard focus, its sibling delete paints a 44px circle on top of the lit row with `--bg-row-action` (`bgRowAction` on Android): canvas ink `#09090B` in dark and white `#FFFFFF` in light. This opaque feedback preserves the `--status-bad` glyph above 3:1; another hover overlay would fail that floor in both themes. Hover and press on delete keep the row at rest, so delete paints one `--bg-hover` circle on the resting row, where the glyph keeps 3.409:1 or more (#2057). Prefer replacement when you
build a new hover surface; compositing costs a whole neutral step and buys nothing.

0.12 was also the exact value of `--bg-elev-2`, which the hover rule below forbids on its own.

**The granted canvas carries the same value.** `design/canvas/_ds/.../tokens/colors.css` holds the
authoritative token, so it moved to 0.13 in the same change, its readme records limit 2 as closed,
and `design/canvas/README.md` lists the amendment. A canvas token that disagrees with the shipped
one is a trap, not an authority, so the two never move apart.

**Dark is not light reversed.** Reversal is the starting point. Vividness comes down, the dark end needs more separation than the light end, and every pair is remeasured, because contrast is not symmetric.

**One switching mechanism.** A class (or the mobile mode value) is the switch, and `prefers-color-scheme` only sets the initial value. Never let a media query own some tokens and a class own others.

### The accent: warm orange `#C4530F`, granted

**Granted accent: warm orange `#C4530F`, hue 45.** Rose `#BF4D8A` is **retired**, and
emerald is also excluded. There is one accent and no shortlist.

The treatment is **a dark fill with white on it**, in both modes. `--primary` is the lightest value at
which white still clears 4.5 on it, so `--fg-on-primary` is always `#FFFFFF`. The light-fill
alternative, a bright fill carrying the canvas ink, was rendered and rejected by looking.

**What choosing hue 45 cost, recorded because it is the kind of thing that gets re-litigated.** Warm
orange has the tightest separation of any candidate considered: 20 degrees from `--status-bad` in dark
mode. It only clears because `--status-done` was unbound from the accent, which removed the frequent
adjacency of a done habit check beside an overdue chip. It also forced `--status-overdue` off `#B45B00` in
light mode, because that value sat 9.8 degrees away. Both consequences are already applied above.

**Emerald was discarded** because green binds the brand to a success verdict rather than to a state,
and it places Orbit in the green-checkmark habit-tracker slot `BRAND.md` names as a positioning
failure.

**Four roles, four floors, and every candidate clears all four:**

| token | role | floor |
|---|---|---|
| `--primary` | **fill and graphic only, and only for what is NEXT**: CTA background, FAB, progress toward an unfinished goal, level bar, active tab, active nav | `--fg-on-primary` on it >= 4.5 **and** it on canvas >= 3.0 |
| `--primary-soft` | **accent text only**: an accent-coloured word, link, or numeral on the canvas | it on canvas >= 4.5 |
| `--primary-text` | **rationed accent text on raised surfaces** | it on every reachable raised surface >= 4.5 |
| `--fg-on-primary` | whatever sits on the fill | 4.5 on the fill |

**One fill treatment: a dark fill with white on it.** `--primary` is the lightest value at which white still clears 4.5 on it, and `--fg-on-primary` is always `#FFFFFF`.

Consequences that hold either way:

- **`--primary` is never small text on the canvas.** Use `--primary-soft` for an accent word, even where the two resolve to the same byte.
- **A selected state may carry the accent on its glyph and label**, because selection is a live position rather than a finished one. **Completion is not selection**: a done row never takes the accent.
- A future accent change re-measures all four floors. It never eyeballs them.

**Accent rationing.** The accent takes exactly **four roles**, and nothing outside them. The list is stated as roles rather than as components, because a component list reads as exhaustive and then silently contradicts the primitives table.

| role | where it lands |
|---|---|
| **The next action** | the primary CTA, the FAB, an empty state's one filled action |
| **Current position** | the active tab, active nav, a selected card or option including its tint and ring, a focused field's ring |
| **Progress toward something unfinished** | a progress bar or ring that has not completed |
| **Identity** | Orbit's moon, and only there |

**It never marks completion.** A progress ring at 100% goes neutral and a done row is neutral. A streak total is normally a record rather than a next action; the Android home-screen widget is the explicit exception, where its one rationed accent use is the streak figure and `--primary-text` keeps that numeral legible on the raised card. It is **never** decorative on a card, a row, a border, a heading, a static badge or chip, or an icon that is not communicating state. **Fill exactly one action per view.** Put the colour on the background, not the label: a filled button reads as primary, accent-coloured text on a neutral button reads as a link.

**One colour, one meaning, in both directions.** Treat two hues within 15 degrees as the same colour. A status hue inside that band of the accent must move or be retired. Equally, an interactive element rendered neutral is as misleading as a static element rendered in the accent.

**Fixing a failing contrast ratio: move the OKLCH L channel only.** Chroma has negligible effect on contrast, so hold C and H and the colour stays recognisably itself. Remeasure after every change; never assume a fix landed.

### Derivation rules

1. **Alpha tokens are constants.** The surface ladder and the hairlines are white-alpha on dark and ink-alpha on light. They inherit tint optically from the canvas beneath. This is what makes the ladder cost nothing.
2. **The ladder steps must be two visible surfaces.** Adjacent steps sit at least 0.02 alpha apart. The pre-D68 ladder ran 0.04 / 0.05 / 0.06 / 0.06, and `#151517` against `#171719` is not a step.
3. **Any surface that can sit over arbitrary content is authored opaque**, never as an alpha value. That is `--bg-elev`: the overlay panel, menus and popovers.
4. **Opaque neutrals re-derive in OKLCH**: lock C per token, hold one hue across the ramp, and step L evenly in perceived lightness.
5. **Both ends stop short of pure black and pure white.** Neither can carry hue.
6. **Status colours are fixed per mode**, are never accent-tinted, and each stays more than 15 degrees from the accent hue. **`--status-done` is inside this rule, not an exception to it.** It was `var(--primary)`, which is zero degrees from the accent, and that was the same defect that retired `--status-frozen`.
7. **Primary-derived tints** come from `--primary-rgb` (web) and `tintFromPrimary()` (mobile). Never hardcode an accent `rgba` in a component.
8. **`color-scheme: light dark` is declared on the web document root**, with a matching `theme-color` meta. Web only.
9. **`prefers-contrast: more` is a token-override layer, not a third variant.** Override only the tokens that carry the contrast: raise the surface ladder toward solid, give controls a defined border, and widen each foreground gap by at least 15 points of perceived lightness. Then remeasure against the preferred APCA thresholds. Widening without remeasuring is not a fix.
10. **Suppress transitions during a theme flip.** Inject `*,*::before,*::after{transition:none !important}`, force a synchronous style flush, then remove it on the next frame. Without it every colour transition fires at once and the switch smears.

### Shape, shadow, motion, icons

- Radii, enumerated: **0 / 8 / 12 / 16 / 20 / 28**, pill 999. Cards and habit panels 20, wells 12, fields 12, chips and badges 8, overlay panel **28 top radius**, CTAs pill.
- **The app and store icon radius is set by the platform mask** (the iOS superellipse, the Android adaptive mask) and is the one radius outside this scale. Windows applies no mask, so the Windows desktop icon bakes its tile and radius into `icon.ico`; `windowsIconLayers` in `tools/generate-brand-assets.mjs` holds the margin and radius for each size. This radius never appears on a UI surface.

**The app icon is Orbit on the flat `#09090B` canvas, with the accent moon.** The icon keeps the ring visible on both sides of the planet and keeps the moon. A disc with two pills and no ring reads as a pause symbol, so the ring is never cropped out. The icon is the mascot at rest, exactly as `design/brand/orbit-mascot.svg` draws it: the planet, the two eyes, the ring and the moon. An icon layer from 16 to 32px draws the small static face, with its eyes.
- **The pill radius means interactive.** Radius 999 is reserved for something you can press. A static element never wears it, because a non-clickable shape identical to the buttons beside it collects dead clicks. Badges and status chips use radius 8.
- **Habit row completion feedback** paints only inside the visible 28px radius-12 check, never a halo. The 48px target stays transparent. Empty checks retain their status border over `bg-hover`; completed checks layer `bg-hover-opaque` over their neutral fill beneath the checkmark. Leaf and parent controls share one 2px focus outline following the check with a 2px outward offset, inside the target.
- **Nested rounded surfaces use concentric radii: outer = inner + padding.** A parent and its inset child never share a radius. Where the padding exceeds 24, treat the layers as separate surfaces and choose each radius independently.
- Shadows: sh-1 `0 1px 2px rgba(0,0,0,.20)`, sh-2 `0 4px 16px rgba(0,0,0,.28)`, sh-3 `0 12px 40px rgba(0,0,0,.45)`. **There is no glow.** Shadows model occlusion under a lifted surface and never carry a hue.
- **Shadows are for elevation, borders are for structure.** Replace a border that only faked depth with a shadow. Keep a border that divides content or marks a state: dividers, table boundaries, input outlines, selected and focus states.
- **On dark, the 1px ring does the work.** Layered depth shadows are barely visible on a near-black canvas, so a lifted surface reads from its inset hairline plus the scrim beneath it. Reserve sh-2 and sh-3 for surfaces genuinely floating over a scrim.
- **Images carry a 1px outline** at `rgba(255,255,255,0.10)` on dark and `rgba(0,0,0,0.10)` on light, with `outline-offset: -1px` so the ring hugs the corner radius. Never a tinted neutral, which reads as dirt on the image edge, and never `border`, which changes layout.
- Motion: `--ease-standard cubic-bezier(0.2,0,0,1)`, `--ease-out cubic-bezier(0.16,1,0.3,1)`, `--ease-in` for exits. Movement durations 160/220/280; hover durations 240 for a control and 380 for a surface. Transform and opacity only for movement. Full governance in **Motion**.

#### Icons

- **Tabler**, always through the per-platform barrel `@/components/ui/icons`. Never a direct `@tabler/*` or `lucide-*` import: the barrel wraps Tabler to one prop shape so a future set swap is one file. `no-restricted-imports` enforces this.
- **Sizes are the set's native grid: 16, 20, 24. The default is 24.** Tabler is drawn on a 24 grid (`width="24" height="24"`), so an off-grid size such as 22 renders with fractional scaling and looks soft. Inline with text, size to about 1em to 1.25em so the pair scales together.
- **Stroke matches the optical weight of the adjacent text**, on the 24 grid: `1.5` beside 400-weight text at 14 to 16, `2` beside 500 and 600, `2.5` beside 700 or an emphasised standalone glyph. Tabler's own default is 2. One stroke strategy per surface; never mix icon sets on one toolbar.
- **One SVG, recoloured per state.** Icons use `currentColor` and take their states from colour and opacity, never from separate assets. Strip any hardcoded `fill` on import.
- **Outline is the default; fill marks the active state.** Use the pair to communicate state, not interchangeably.
- **Every icon is legible at 16.** Test at the smallest size it renders. Prefer a simplified glyph for small contexts over scaled-down detail.
- **Align optically, not geometrically.** Icons with directional or asymmetric mass need a 1 to 2px nudge off mathematical centre. For a pill with a trailing icon, the icon-side padding is the text-side padding minus 2.
- **Under RTL, flip only direction-dependent glyphs**: navigation chevrons and arrows, text-block glyphs, send-style glyphs. Never flip logos, checkmarks, physical objects, or media playback controls.
- Hit targets: 48 minimum, 56 comfortable. See **Accessibility**.

## Type roles

Use the semantic roles, not raw sizes.

The Orbit line uses the role `orbit-line`: Geist 400, 16px, line height 1.4, `--fg-2`. In a one-question flow it uses `secondary`: 14 over 20, one line at 360.
The step question of a one-question flow uses the `h2` size, 22 over 28, in the display family, at every width.

**thomasluizon/orbit-tickets#421: the Pro drawing's type pairs are named roles.**
`display-heading` is Space Grotesk 500, -0.02em, fg-1: 28px/1.18 in the compact
shell and 34px/1.15 wide. `allowance` is Space Grotesk 600, -0.02em, fg-1, tabular:
34px/1.05 compact and 44px/1.02 wide. These values come from
the compact and wide heading and allowance styles of `design/canvas/Orbit Pro.dc.html`.
Both roles retain the upgrade screen's existing `sm` boundary: 40rem on web,
640 logical pixels on mobile. The drawing names compact and wide presentations without a
transition width; preserving the existing boundary is the implementation mapping.
Shared `responsiveTypeRoles` owns the pairs; web exposes `t-display-heading` and
`t-allowance`, and mobile resolves them through `responsiveTypeStyle` as window width changes.
The existing `t-display` role is unchanged; migrating its other consumers is a separate decision.

The price-loading composition keeps the drawn settings placeholder rows and reserves the
height the loaded tier cards occupy, including annual, monthly and coupon content, so the
price response does not shift the layout.

| Role | Family | Size/Weight | Line-height | Tracking | Colour |
|---|---|---|---|---|---|
| hero | Space Grotesk | 60/600 | 1.05 | -0.025em | fg-1 |
| display | Space Grotesk | 44/600 | 1.05 | -0.02em | fg-1 |
| h1 | Geist Sans | 28/600 | 1.15 | -0.015em | fg-1 |
| h2 | Geist Sans | 22/500 | 1.20 | -0.01em | fg-1 |
| row | Geist Sans | 17/400 | 1.35 | 0 | fg-1 |
| body | Geist Sans | 16/400 | 1.55 | 0 | fg-1 |
| secondary | Geist Sans | 14/400 | 1.55 | +0.005em | fg-2 |
| meta | Geist Mono | 12/400 | 1.40 | +0.02em, tabular | fg-3 |
| eyebrow | Geist Mono | 12/500 | 1.20 | +0.08em, UPPERCASE | fg-3 |
| num | Space Grotesk | inherit/500 | 1 | 0, tabular | fg-1 |
| num-xl | Space Grotesk | 44/600 | 1 | -0.02em, tabular | fg-1 |

**A visual type role is not a semantic level.** `display`, `h1` and `h2` are looks; `<h1>` and `<h2>` are structure. Choose them independently, do not skip heading levels, and keep one `h1` per surface. Never pick a heading element for its default size.

**Heading sizes descend with level.** A subordinate heading never renders more prominently than its parent. A heading is never smaller than body text unless it is deliberately a label-style overline.

**Tabular numerals on any value that changes.** A timer, a counter, a streak count and a price all shift layout as they update.

**Text stays selectable**, including chrome. Use `user-select: none` only on a specific drag or gesture surface.

### Measure and wrapping

- **Cap body and prose measure at 45 to 75 characters, target about 65ch.** A paragraph never spans the full container. Tune line-height with the measure: a wider line needs more leading.
- **Break an unbroken token only when running prose cannot otherwise fit.** Paragraphs, links and inline code use `overflow-wrap: anywhere`. Labels, row titles, tile captions and headings never break inside a word; a label that does not fit is a copy or layout defect.
- `text-wrap: balance` on headings, `text-wrap: pretty` on body and description copy. Skip both in long-form. **Never hand-break with `<br>`.**
- **App-authored headings stay on one line at the default text size.** Test both locales at every compact width; shorten copy, restructure the layout or move secondary content to disclosure. Never shrink the text to make it fit. Large accessibility text follows the large-text rule in **Voice**. A step question in a one-question flow is a sentence. It may wrap to two balanced lines at the default text size. It never takes three lines at 320 in either locale, and it never ends in an ellipsis.
- **Ration eyebrows: at most one per three sections, hero included.** An eyebrow labels a section, it never enumerates one. Numbered meta-labels are banned outright.
- **Person-typed and Google-provided text gets the full row width first**: habit names, event titles and emails own the headline, with time, source and other metadata beneath. If the headline still does not fit, wrap only between words to at most two lines, then use an ellipsis. An unbroken token (an email, a URL, a code or a word longer than the row) never breaks inside itself: it stays on its line and ends in an ellipsis. Keep the full text one tap away in the row's destination or expanded state and in its accessible name. Habit detail reading headings remain unclamped: words wrap and oversized tokens ellipsize without scrolling, with the full title in the pencil editor input. Running prose, such as a paragraph or a sentence in a message, keeps `overflow-wrap: anywhere` as its last resort. App-authored labels never truncate.
- **Text aligns to the start edge.** Two things are centred: Hoje's date pager, and the block of a one-question flow, a result dialog, a prompt sheet and an empty state. Numbers in a table align to the trailing edge. Justified text does not exist in this interface.
- **Underlines take their metrics from the font**: `text-underline-position: from-font` and `text-decoration-thickness: from-font`, with `text-decoration-skip-ink: auto`. Only colour animates reliably on a real underline; build any other animated underline as its own element.

## Layout & spacing

- **In the compact shell (Android at every width, web below 1024), a screen shows one primary task.** Name it before building. Filters, sync status, legends, attachments and per-item extras go behind one visible, labelled entry into a sheet or menu. Each view keeps one primary view switch inline (for example Mês, Semana, Período, Agenda). Each group gets 24 of space from the next. Before a new element joins a compact screen, answer: what does the person lose if it leaves?
- **Row heights are minimum heights, never fixed heights.** Rows grow with text size; every screen works at 200% text without clipping or overlap. At the default text size, restructure labels into separate rows or move controls to disclosure instead of wrapping or shrinking them; at large accessibility text a label may wrap inside the taller row, as the large-text rule in **Voice** says.
- **Disclosure preserves selection.** Closing a sheet or menu keeps the selected date, view mode, scroll position and draft.
- **Every input is simple first.** Offer levels, not a wall of options. Keep correct spacing, hover spacing included. Ask human questions, not system labels.
- **The app feels like a native mobile app at compact widths.** Put less on each screen, secondary content in sheets, menus and drawers, and breathing room around every group. This rule wins where any other text in this file permits the opposite.

- **A card is not a layout primitive.** Group with space and alignment first. A card earns its place only when its content is a genuinely separable, actionable object. This is the upstream rule that stops eight identical rectangles.
- **Group with space, not lines**, in this order: negative space, then a background shape when a group must read as one unit, then a separator line as a last resort for dense data. When a separator is genuinely earned, keep it quiet, and **never pair it with a large gap: the gap already did the job**.
- **Keep controls distinct from content, in both directions.** An interactive element carries a background, a border, or a consistent control zone. A static element never wears control styling.
- **Name one focal element per view before building.** Make it win by size, weight, contrast and surrounding space, and demote everything else deliberately. Only one element animates prominently at a time. Orbit's ring turn belongs to the step change it comes with. The two count as one motion.
- **At any decision point keep simultaneously-considered options at 4 or fewer.** Top-level nav 5 or fewer, form fields 4 or fewer per visual group, 1 primary plus 1 to 2 secondary actions with the rest in a menu. 5 to 7 needs grouping or progressive disclosure; 8 or more is a defect.
- **Every input surface follows three rules:** "Simple to understand first: not a wall of options or questions. It has levels." "Correct spacing, including hover and press spacing." "Questions, not system labels: 'when do you want to be reminded?', as a person talking to a person." Ask one question first, reveal its follow-up from the answer, and keep interaction paint inside the field column. Hidden follow-ups retain their draft values.

- **Give flex and grid children `min-width: 0`** so long unbroken content shrinks instead of blowing out the track. **Never put a fixed width or a fixed height on a text container**; use `max-width`, and `min-height` where a floor is needed. Prose and descriptions may wrap. An app-authored label never wraps and never ends in an ellipsis: see **Labels at compact width**. Plan for substantial pt-BR growth rather than one universal percentage.
- **Align to shared edges.** Every stray edge reads as noise. Use one spacing step per level of subordination.
- **Order by importance.** The most important content sits near the top and the leading edge. Within a row, identifying content leads and metadata and actions trail. Think in leading and trailing, never left and right, and use logical properties (`margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `text-align: start`) for anything direction-dependent.
- **Hint at hidden content.** Progressive disclosure needs a visible affordance: a row of content-hugging chips shows at least 16px of the item cut by the scroll edge and hides at least 16px of it, choosing the gap from the spacing scale. Composer strips measure the rendered chip widths, including beside the disclosure control. When no gap produces the peek, use the smallest leading inset from the same scale that does, preserving chip order and content widths on both platforms. Other scroll rows let the next item peek 16 to 32px past the scroll edge. A disclosure control whose label states what is hidden is an alternative.
- **Align shared elements across side-by-side cards to the same Y** and pin each card's CTA to its bottom, so the buttons form one line.
- **Build multi-column layouts with CSS Grid**, never flexbox percentage math. Prefer container queries so a component adapts to its column rather than the viewport. Web only.
- **Structural hacks are banned:** a negative margin undoing a parent's padding, an escape-hatch `calc()`, and absolute positioning used to dodge layout flow.
- **Respect `env(safe-area-inset-*)` on fixed elements**, using `max(<base>, env(...))`, and ship `viewport-fit=cover`.
- **Content bleeds, controls float.** Backgrounds and media may reach the viewport edge; controls and text stay inside the layout margins and safe areas.
- **Breakpoints come from the content, not from device presets.** Hold the expanded layout while it genuinely fits and collapse late. Test the smallest and largest sizes first.
- **Never park a critical action where it can be clipped**: the bottom of a resizable pane, below the fold of a fixed-height overlay, behind the keyboard. If an overlay's body scrolls, its action row does not.
- **A sidebar uses the same background as the canvas.** A hairline is the only separation it earns. Web only.

### Hoje date pager

The centred label is the return-to-today control on Hoje, Calendário and any other date navigator
that offers a jump to today. Away from today, tap, Enter or Space returns to today; on today it does
nothing.
Its accessible name includes the displayed date and the localized return action when available.
It keeps the shared 48px touch floor, padded interaction feedback and exactly one focus indicator.
There is no separate Hoje jump pill.

The previous-day target starts at the leading content edge and the next-day target ends at the
trailing content edge. Each target remains 48px wide and at least 48px high. The day title and
numeric date occupy the remaining space, with equal 12px gaps to the targets, centred within 1px
of the content-column centre. Both labels stay whole on one line at the default text size at 320,
360, 384 and 412. The column retains its 16px shell inset. The title keeps display 22/500 and the
date keeps mono 12 with tabular numerals. Large text follows the wrapping rule in **Voice** without
clipping or overlap. This placement applies on Android and web, including the wide content column.

## Primitives kit

Web in `apps/web/components/`, mobile mirror in `apps/mobile/components/`: same name, same props, same behaviour.

**Headless behaviour, Orbit visuals.** A primitive's behaviour comes from Radix Primitives on web and rn-primitives on Android; its look comes from Orbit tokens. Reimplementing focus, dismissal or keyboard handling where a headless primitive exists is a defect. Migrated twins expose the same applicable parts: `Root`, `Trigger`, `Portal`, `Content`, `Item`, with the same props and behaviour.

**Expose component state as `data-*` attributes** so styling and tests hook onto state rather than class names. A boolean attribute is present or absent, never `"false"`. An enumerated attribute carries a string value.

| Primitive | Key specs | Web | Mobile |
|---|---|---|---|
| NavHeader | Object views: minimum height 56px, start-aligned sentence-case Geist Mono 12/500 title with no tracking, back chevron 24/2.0, right slot help / close / share | `ui/app-bar.tsx` | `ui/app-bar.tsx` |
| PageHeader | Pushed pages: 8px row gap, 8px top and bottom padding, 8px start and 16px end padding, hairline below; ghost back button 48px with arrow-left 20; start-aligned sentence-case title at `--fs-lg`/500 on one line, never truncated. Avisos adds an options button (`dots-vertical`) at the trailing end of the first row; its menu holds 'mark all read' and 'clear all' (with a confirmation). Avisos shows no bell, because it is the destination. Drawn in Orbit Busca, Sobre, Pro, Assinatura and Avisos. | `ui/page-header.tsx` | `ui/page-header.tsx` |
| Pager | caller-controlled segments and back/forward controls, unavailable handlers disable controls, closing action replaces forward | `ui/pager.tsx` | `ui/pager.tsx` |
| SegmentedControl | 2 to 4 views of one subject, selected neutral surface with current-position ring, caller words, whole-control and option disabled states. In the compact shell it is the last line of its screen header group (never above the header), spans the content column, centred; segments grow from their own label width and share the remaining width equally, with 8px inline padding and 14px labels at the default text size. The Bans rule applies: a set of options never wraps onto a second line. Labels stay whole on one line at default text size; above font scale 1.3 or web text zoom 130%, words may move to another line inside taller segments, without clipping or truncation. Measure the real labels at the current width and text size. If any segment cannot contain its longest word, fold the entire selector into one selected-label trigger with the existing chevron and Menu. The menu lists every option vertically at full width, marks the selected option and retains the same selection callback and disabled states. Resizing, text size and locale changes remeasure and restore the segments when they fit. This preserves the last header line and disclosure pattern in `design/canvas/Orbit Calendario.dc.html`, under the Bans authority over the shared drawing primitive. Enforced by `segmented-control-labels.test.ts` (every call site and both locales) and mobile `segmented-control-geometry.test.tsx`, web `calendar-header-controls-geometry.test.tsx`, web `calendar-header-tracks-geometry.test.tsx` and web `plan-selection-geometry.test.tsx` | `ui/segmented-control.tsx` | `ui/segmented-control.tsx` |
| SectionTitle | Geist Sans 20/500 -0.01em, optional mono uppercase eyebrow, fixed scale spacing, no action slot | `ui/section-label.tsx` | `ui/section-label.tsx` |
| ListRow | minimum height `--row-h-compact` (52) for one line or `--row-h` (68) for two lines; rows grow at larger text sizes; icon 24/1.5 in a 28px slot, title Geist Sans 17/400 on one line, desc 14 fg-3 on one line or absent, value fg-3 + trailing chevron 24 fg-3; when title and value do not fit one line at 320, the value moves to the supporting line; in one group every row has an icon or none does; **draws no rule of its own**; 16 inline inset and one trailing edge for every body part, 12 block padding; in a padded column the content shares the column edge and the transparent hit area reaches 16 beyond it, while paint stops 4 inside that reach; danger icon = status-bad and danger title = status-bad-text | `ui/list-row.tsx` | `ui/list-row.tsx` |
| SettingsGroup | the only owner of row separation: a hairline *between* adjacent rows, never after the last | `ui/settings-group.tsx` | `ui/settings-group.tsx` |
| Switch | a labelled switch renders as a ListRow whose whole body toggles it; 48x28 pill, 22px thumb, on = primary / off = `--track-empty` | `ui/switch.tsx` | `ui/switch.tsx` |
| Radio/RadioRow | 24px, selected = primary fill + 9px dot, else inset 2px `--track-empty` ring | `ui/select-check.tsx` | `ui/select-check.tsx` |
| Badge | **radius 8 chip, never a pill**, Geist Mono 12/500 +0.06em sentence case, `text-box` trimmed; variants solid / outline. The solid badge uses `--bg-well` fill with `--fg-1` text meeting 4.5:1 contrast in both themes. | `ui/badge.tsx` | same |
| IconButton | one 48px round ghost target, borderless neutral hover and press fill, localized accessible name and web tooltip; universal actions, including Orbit block refresh and paging | `ui/icon-button.tsx` | `ui/icon-button.tsx` |
| PillButton | pill CTA, radius 999, 5 variants x 2 sizes off shared `BUTTON_SIZES`. Full canon in **Buttons** | `ui/pill-button.tsx` | `ui/pill-button.tsx` |
| StatTile | radius 20, `--bg-card` + inset hairline ring, padding 16 in the compact shell, value Space Grotesk 22/600 tabular on one line, label 14/20 fg-2 on one line, never clamped and never broken inside a word. A row holds only as many tiles as keep every label on one line at 320 in pt-BR, at most 3. A long value (a weekday, a habit name) uses its short form or becomes a list row. A plain figure row with no tile chrome is preferred where the figures are not separable objects | `ui/stat-tile.tsx` | same |
| TierCard (composed) | radius 20, selected = `--primary-dim` tint + inset 1.5px primary ring; price Space Grotesk 22/600 | `upgrade/plan-selection.tsx` | same |
| InfoCard | radius 20, borderless tonal aside, **one tone**: `--bg-elev` with an fg-3 icon. There is no accent variant, because a static informational card is not one of the four accent roles | `ui/info-card.tsx` | same |
| Input | min-height 54, radius 12, `--bg-field` + inset `--border-control`, **visible persistent label** 14/500 fg-2, single line or multiline | `ui/input.tsx` | `ui/input.tsx` |
| OtpInput | 6 boxes over one real input, radius 12, `--bg-field`, active inset 2px primary, Geist Mono 26/500, `type="text" inputmode="numeric"`, `autocomplete="one-time-code"`, `spellcheck="false"`. Paste of a whole code MUST work | `ui/otp-input.tsx` | `ui/otp-input.tsx` |
| Checkbox | 24px neutral completion box, error ring, distinct disabled and loading states, button or paint-only span | `ui/checkbox.tsx` | `ui/checkbox.tsx` |
| CheckRow | whole-row checkbox hit target, required label, error replaces description, trailing mono value | `ui/check-row.tsx` | `ui/check-row.tsx` |
| TimeField | min-height 54, radius 12, 24-hour wire value with `h23` or `h12` presentation | `ui/time-field.tsx` | `ui/time-field.tsx` |
| DateRow | formatted immutable date and optional reason, with no control role, focus or chevron | `ui/date-row.tsx` | `ui/date-row.tsx` |
| Composer | The composer has no collapse control (#2108; owner: "remove this feature, remove that arrow, so the prompt suggestions look complete"), and shell clearance follows its actual height. A growing pill, minimum height 56 (`--touch-comfy`): a mark-only Orbit entry button at the leading edge inside (habit detail at every width), one input, an attach `+` icon button, and one filled upward send arrow at the trailing edge, available for queuing while a reply runs. Trailing controls have adjacent 48px targets with one equal gap of the shared fill clearance (`INTERACTION_FILL_CLEARANCE`). The field retains usable input width and the row wraps when its named controls need more room (#1607). Photo, document and voice open from the `+` Menu, which follows the Menu width rule. The input grows to 5 lines, then scrolls inside. Recording shows one row: a live waveform of the voice level, the timer at the end and a visible stop; transcribing shows the status word inside the pill in one row; attachments show as a tray inside the container; at limit and offline show the reason and recovery above the pill; retry takes the send position. The top rule stays. State exposed without class hooks | `shell/composer.tsx` | `shell/composer.tsx` |
| Overlay | see **Overlay** | `ui/sheet.tsx` | `ui/sheet.tsx` |
| Toast | brief confirmation and undo only; stable live region; timed confirmation uses a 5000ms minimum; action toasts dismiss after the standard duration, manually, or on destination change; done uses `--status-done`; actionable errors and sync failures stay in a persistent surface | `ui/toast.tsx` | `ui/app-toast.tsx` |
| Skeleton | one accessible busy unit shaped as habit row / settings row / stat tile / grid; opacity pulse only | `ui/skeleton.tsx` | same |
| TabBar | caller-owned items and words, one current position, top hairline on opaque canvas, 80 tall above the gesture inset: a 56x32 indicator that carries the press and hover fill around icon 24 (active filled primary / inactive outline fg-3 1.5), 4 of space, label 12/500 on a 16 line, one line (active primary-soft / inactive fg-3), growing to the shared measured 1.25 font-scale cap; four destinations stay on one row from width 320; above the cap a long press shows the icon and full-size label centred on screen until release, without navigating, following [Apple’s large content viewer guidance](https://developer.apple.com/documentation/uikit/uilargecontentviewerinteraction); keyboard focus above the cap shows the same viewer until blur or Escape on web, keeping focus on the tab; accessible names always keep the full label, the block centred with 14 above and below; navigation only; a tap on the active item scrolls it to the top; create belongs to the shell | `navigation/bottom-tab-bar.tsx` | `navigation/bottom-tab-bar.tsx` |
| EmptyState | required title, one action; `OrbitMascot` at 96 in the compact shell and 128 at 1024 and above. An optional disclosure follows the action inside the same 24px stack and symmetric padding (#1896) | `ui/empty-state.tsx` | same |
| OptionCard | the quick option of a one-question flow. Minimum height 56, radius 20, label centred, up to 4 words on one line; a selected option takes the current-position ring in `--primary`, and focus keeps the `--fg-1` ring | `ui/option-card.tsx` | `ui/option-card.tsx` |
| ErrorState | one caller-owned message and one optional text action; no code, severity or detail slot. A full-surface error (`fullSurface`, the load failure of a destination or a pushed screen) draws `OrbitMascot` in Parado above the message, at 96 in the compact shell and 128 at 1024 and above; an error inside a section, a sheet, a toast or a destructive confirmation draws none | `ui/error-state.tsx` | same |
| CapacityNotice | neutral limit message, optional explanatory body and one action; never `--status-bad`. Where the AI is the missing part on an AI surface (offline or at a limit), Orbit rests (Descansando) at 48 beside the message; a boundary on a surface that works without the AI draws no mascot | `ui/capacity-notice.tsx` | same |
| Slider | Radix and rn-primitives single thumb; 4px `--fg-3` track, `--primary` fill and 24px thumb inside a 48px target; radius 999, one 2px focus ring, standard hover duration; arrows, web Home and End, touch drag and native accessibility adjustments share decimal steps measured from min | `ui/slider.tsx` | `ui/slider.tsx` |
| QuestionScale | radio group of five equal options from 1 to 5, minimum height 48, radius 12, `--bg-well` selection and `--bg-hover` interaction, `--fg-1` numerals and `--fg-3` end labels beneath; no initial selection, one focus ring, growing text rows | `chat/question-controls.tsx` | `chat/question-controls.tsx` |
| ProgressBar | 8px pill track `--track-empty`, primary fill | `ui/progress-bar.tsx` | same |
| ProgressRing | thin band, primary sweep on a `--track-empty` track | right rail / Today | same |
| BarChart | 96px neutral bars; each full column is its target, as DayCell uses its full column, with height at least shared `TOUCH_TARGET_MIN`, adjacent edges and no overlap or horizontal scroll; one radio group with a roving web tab stop, tap/click, arrows and Home/End; today selected on open, selected bar `--fg-1` and all others `--fg-2`; short weekday/date and done count directly above the selection, clamped inside the chart; zero and unscheduled days retain a 4px stub, unscheduled readout names that state; first/last dates below and figure rows retained | `ui/bar-chart.tsx` | `ui/bar-chart.tsx` |
| DayStrip | compact horizontal history, habit and account scopes, caller-owned labels and words; done and active are neutral, frozen uses a neutral snowflake, missed is outlined, not scheduled is a well, and only today uses primary | `dates/day-strip.tsx` | `dates/day-strip.tsx` |
| DayCell | full-column month-grid target, minimum height 44px, tabular day number, read-only by default; `scheduled={0}` derives not scheduled, counts derive none, partial, or full, partial uses the exact fraction, full is neutral, and only today or selected uses primary position treatment; keyboard focus on any day replaces that treatment with one inset 2px `--fg-1` ring (`tokens.fg1` on mobile) and a `--bg` band (`tokens.bg` on mobile) directly inside it, so the ring differs from the selection ring, the today ring and a light outcome disc; forced colours keep the system `Highlight` outline. On mobile the disc is 34px at the default text size and grows with the system font scale up to its column width, and every mark, ring, placeholder and read-only numeral of the grid uses that size; the numeral stops growing only when the column has no more room, and font scaling stays on | `dates/day-cell.tsx` | `dates/day-cell.tsx` |
| MonthGrid | semantic month group with caller-owned weekday labels, column count derived from those labels, and no header when the label list is empty | `dates/month-grid.tsx` | `dates/month-grid.tsx` |
| EventRow | read-only timed or all-day event row with required title and optional source; time and all-day label are mutually exclusive | `dates/event-row.tsx` | `dates/event-row.tsx` |
| TimeGrid | Google Calendar week pattern: names at 12 with up to two lines and word-boundary ellipsis, status rings and time beneath when space permits; per-day any-time chips at 28 inside distinct 48 targets, first chip plus +N from three items, full names in disclosure; natural short weekdays and a single 24 today date disc; header and lane pinned only while together they occupy at most half the hour viewport, otherwise scrolling with the hours, aligned gutter, horizontal column scrolling, one hour scroller opening with now in its upper third or at the earlier of 07:00 and the first timed block for another week | `calendar/calendar-time-grid.tsx` | `app/(tabs)/calendar/_components/calendar-time-grid.tsx` |
| HabitRow | each row owns a radius 20 body, current `--bg-card` surface fill and inset 1px `--hairline` border; 46px emoji well radius 12 `--bg-well`, name Geist Sans 17/500, meta 12 fg-3; trailing 28px rounded-square check, radius 12, inside its existing 48px target. Empty has a 1px `--status-empty` border; done uses `--status-done` fill and the canvas-colour check; overdue and bad retain their status colours, read-only stays dimmed and not tappable, parent progress follows the same rounded-square perimeter. **Never frozen and never skipped**, see the habit list rules. Per-row overflow menu. Owner standard: “esse e o novo padrao dos habitos”, [landing Figma rows](https://www.figma.com/design/aLwwyaY3Dtw1NVesAWsNO7?node-id=7-72), nodes `7:72` and `7:84` | `habits/habit-row.tsx` | `habits/habit-row.tsx` |
| BlockFrame | the container every generative block inherits: five states, header count from `items.length`, one pinned action row, block scoped polite live region, no entrance animation | `ui/block-frame.tsx` | `ui/block-frame.tsx` |
| Proposed | the tenth state wrapper: `--fg-3` inside an inset dashed hairline, radius 12 field / 8 row / 20 block, never the accent | `ui/proposed.tsx` | `ui/proposed.tsx` |

Segmented view tracks retain 8px between full-segment fills, 8px segment inline padding and
48px minimum targets. Their well has no inline padding and keeps 4px block padding. The paired
`ui/segmented-control.tsx` owners measure those same insets; Android paints its 2px position ring
as an absolute overlay so it consumes no label width. The four Portuguese calendar labels leave
at least 8px spare in a 288px frame before spare width is shared among segments. Unit geometry
cases compute that budget from the real labels, padding, gap and `getSegmentedControlLayout`.

**`OptionCard` states.**

| State | Shows |
|---|---|
| default | `--bg-card` |
| hover | `--bg-hover`, 240ms |
| focus | inset 2px `--fg-1` |
| active | scale 0.96 and `--bg-hover` |
| disabled | dimmed, with the reason in text beside it |
| loading | none; a choice is local |
| error | inline under the free field, in `--status-bad-text`; the text stays |
| empty | the free field is empty; its action shows the hint on submit |

## Overlay

One primitive covers the drawer, sheet, dialog and modal. It presents as a bottom sheet below the `sm` breakpoint and as a centred dialog at `sm` and above. The result dialog is the exception. It uses a centred presentation of the same primitive at every width, on web and Android. **83 callers inherit whatever this primitive gets wrong**, which is why the rules below are mechanical.

### The library, per platform

| platform | library | version and contract |
|---|---|---|
| **web** | **`@base-ui/react`**, `Dialog` from the `./dialog` subpath | 1.7.0, MIT, `github.com/mui/base-ui`, peer `react ^19` |
| **mobile** | **`@lodev09/react-native-true-sheet`** | 4.0.1, already installed |

**Web rationale.** The primitive is `ui/sheet.tsx`, built on Base UI's `Dialog`. It replaced `app-overlay.tsx`, which hand-rolled the backdrop, the focus trap, the body-scroll lock, the overlay stack and the portal in one 375-line component carrying a `no-giant-component` deferral. That component rendered `<dialog open>` rather than calling `showModal()`, so it got none of the platform's free behaviour and rebuilt the trap, the background inertness and the Escape handling by hand, then needed `z-[9999]` because it never entered the top layer. Base UI supplies all of that behind one `modal` prop, which is code standard 11 applied exactly.

It also deleted `apps/web/lib/overlay-stack.ts` and two defects with it: the `z-[9999]` that violated this document's own arbitrary-z-index ban, and a grabber with no gesture handler, so web drag-to-dismiss was decorative and nothing was lost by not replacing it. Anatomy: `Dialog.Root` (`open`, `modal`, `disablePointerDismissal`, `onOpenChangeComplete`), `Portal`, `Backdrop`, `Viewport`, `Popup`, `Title`, `Close`. Note the peer dependency `@date-fns/tz ^1.2.0`, which `apps/web` does not yet have; `date-fns ^4.4.0` is already present.

**Mobile rationale.** The library is not the defect, the wrapper is. TrueSheet handles detents, scroll coordination, the dimmed backdrop, the keyboard and the Android back button natively. `@gorhom/bottom-sheet` stays banned by `local/no-gorhom-sheet`, because its `present()` and portal no-op on the New Architecture in release builds. **Never navigate in the same tick as closing a sheet.**

**The 83 callers were migrated in R1 (`#42`).** Both platforms now expose one close path: take `{ sheetRef, closeSheet }` from `useSheetHost()`, pass `ref={sheetRef}`, and call `closeSheet()` or `closeSheet(action)`. `onClose` fires only from the completed dismissal, so a caller never flips the open state directly.

**One exception, and only one.** An account replacement under a running tab hides the previous
account's overlay immediately, without an exit transition. Most owners reset their open flag through
`useAccountScopedState`. `CreateHabitModal` gates its rendered sheet by account generation before
its owner closes the flag. The exit would keep the previous account's content visible. Nothing else
may flip the flag.

Android wide sheets stay bottom-attached to the centred shell column with TrueSheet's `maxContentWidth` and `placement: 'center'`. TrueSheet ignores `presentation` on Android and supports `detached` only on web, so web keeps its centred dialog at `sm` and above as a platform adapter.

### Sizing

- **An overlay is content-height by default.** It grows to its content and stops.
- **A fixed detent is allowed only where the content is genuinely long, and never as the default.** The mobile primitive opens on the `'auto'` detent so a short sheet takes only the height it needs; the older `['50%','80%']` default opened a short sheet with a third of the panel empty.
- An overlay never exceeds 85% of the viewport height. Past that it is a screen, not an overlay.

### Scroll ownership

- A destination view with a time grid keeps one vertical scroller: the grid fills the height the page leaves, and the page does not scroll in that view. On web, `data-page-viewport` bounds the shell content and route wrappers only for that view; other views keep their page scroll and shell bottom clearance.
- **Exactly one page-level scroll container per overlay, owned by the primitive.**
- **A caller never nests its own scroll container inside a scrollable sheet**, except for the bounded TimeField columns below. TrueSheet's native scroll coordination stays off by omitting `scrollableRef` while the primitive owns the body scroller. The native footer uses absolute positioning and owns its bottom safe-area inset.
- **An overlay never opens scrolled away from its own first line.**
- `overscroll-behavior: contain` on the scroll container, so scrolling inside never scrolls the page behind it.

**TimeField is the one sanctioned nested-scroll exception.** Its hour, minute and optional
day-period columns scroll only their own values. Each column has a bounded viewport, capped at
220px and shrinking with the space left by the sheet header, body padding and pinned footer.
The primitive's `boundedBody` option owns that allocation and keeps the page-level body scroller.
Columns must not transfer scrolling to the body: web uses `overscroll-behavior: contain`, and
Android disables nested scrolling on each column and wraps its viewport in a local gesture-handler
root with a native scroll handler that activates on touch-down and disallows interruption.
TrueSheet yields the claimed stream before the first move, keeping drags with the column in
either direction. Simultaneous option tap handlers preserve selection and reject drags, while
the radio controls retain keyboard and accessibility activation. Scroll indicators expose the
remaining values.

Render tests on both platforms must prove that the selected values open fully in view and every
value remains reachable in short, narrow windows. Done stays in the pinned footer, cancellation
discards the draft, and localized hour-cycle selection and keyboard entry keep their existing
contract. No other caller gains a nested scroller from this exception.

### Anatomy

Grabber (mobile presentation only) · header (title, optional description, close) · body (the single scroll container) · footer (actions, pinned, never scrolling with the body) · safe-area and keyboard insets on both.

Every sheet footer on web and Android applies the action-row rule in **Buttons** through `ActionRow`: trailing, label-hugging `sm` actions, with the ghost dismissal before the filled action when paired.

**The sheet primitive owns the body's outer padding on both platforms:** 8px at the top,
24px horizontally and 24px at the bottom. Callers add only spacing between their content groups,
never a second outer inset or a trailing spacer. A card or row inside the body keeps its own
internal padding. Header padding is 16px top, 24px horizontally and 8px bottom; the pinned action
row uses 16px top, 24px horizontally and 24px bottom. Safe-area clearance and mobile footer
reservation belong to the primitive separately from this content padding.

**Fixed-column date grids keep all seven 44px targets inside the body.** The date picker requests
a 308px minimum body width. The primitive reduces only that body's horizontal inset as the panel
narrows below 356px, stepping down the spacing scale (24, 16, 12, 8, 4) to the largest inset that
still fits the grid, and restores 24px when space permits. The top and bottom padding, header and
footer stay canonical. This stepped inset applies on both platforms;
ordinary sheet content keeps its 24px horizontal inset at every supported width.

**The panel is `--bg-elev`, authored opaque.** An overlay sits over arbitrary content, so a translucent panel cannot have its text contrast checked. The backdrop is `--scrim`. Radius 28 at the top on mobile presentation, 20 all round at `sm` and above.

### Dismissal contract

- Escape, backdrop press, the close button and Android back all route through one `requestDismiss(reason)` path. Escape dismisses whatever opened last.
- A dirty form blocks interactive dismissal and routes to a confirm instead. It never discards silently.
- On open, set the background `inert`, then move focus into the panel. **For a destructive confirmation, focus the least destructive action.**
- On close, restore focus to the trigger. If the trigger is gone, move focus to the nearest logical container.
- The scrim is a control, not decoration, so it keeps its pointer events.

### States

All eight, by name: default · hover · focus · active · disabled · loading · error · empty. The canvas draws the overlay at **both short content and long content** in `design/canvas/Orbit Sobreposicoes.dc.html`, so the sizing and scroll rules are visible rather than described.

### The result dialog

A flow that creates or changes a record closes with the result dialog. It never closes on an empty screen, and never with a toast alone. The introduction is the exception: its first habit ends on the last screen of the introduction, which shows the habit, and no dialog opens over it.

The dialog is centred at every width. The panel is `--bg-elev`, radius 20, `PADDING.cardInset`, sh-3, over `--scrim`. It holds Orbit at 128 in the happy state, a title, one sentence, and at most two actions.

**The sentence comes from the saved record.** It says what was created, for which date and time, and where it lives. It uses `Intl`, the person's clock setting and the account time zone. Each case is one full templated string.

One filled action opens the place the sentence names. One ghost action starts another. Focus moves to the filled action. Escape, a scrim press and Android back dismiss to the surface underneath. The dialog has `role="dialog"`, a name from its title and a description from its sentence. It never dismisses itself.

A one-press reversible action never opens it. Log, skip, select and reorder keep their in-place feedback. A flow with more than one step that creates or changes a record ends in the dialog. A one-press or one-field change keeps in-place feedback. After a destructive flow the dialog shows Orbit in Parado with no hop. A confirmed change inside the conversation stays in the thread.

### The prompt sheet

A sheet in which Orbit offers one thing draws `PromptSheet`. It composes `Sheet` and keeps the one close path of `useSheetHost`. The calendar import, the import with Orbit, the marketing email consent, the referral, the milestone share and the review request use it. A destructive confirmation and the end of trial dialog never use it.

The header row holds the close control and no visible title. The accessible name of the sheet is the title. The body is one centred column, 420 at most: Orbit at 96, the title, one sentence, then any extra content that the offer already has. The milestone card preview scales by the smallest of 1, the column width over 360 and the height that the sheet leaves under its 85% cap over the card height, so the sheet does not scroll. The card is at least 56 tall at 320 wide and at least 120 tall at 375 by 667. Only the preview shrinks: the shared image keeps its 360 width and its full content. A sheet error takes the sentence slot and never adds a block. In a window less than 624 tall, Orbit is 48 and the space between the body column and the footer stack is 24 in place of 40. Orbit is decorative and hidden from assistive technology. It loops as `OrbitMascot` defines, and it never hops. The gap is 12 between Orbit, the title and the sentence. On Android and iOS, in a window less than 624 tall, that gap is 8 and the column starts 8 higher, because the mobile `Sheet` keeps a 24 scroll edge peek under its cap. A prompt sheet with extra content, in a window 700 or less tall (`SHORT_PHONE_HEIGHT`, such as the iPhone SE at 667), moves Orbit at 48 into the header row, centred on the axis of the panel and on the row of the close control. On a phone the height is the window height minus the top and bottom safe area insets. That Orbit stays decorative, takes no press and never covers the close control. The title then starts at the end of the header row, the gaps between the title, the sentence and the extra content are 8, and the space from the extra content to the first button is 16. The other prompt sheets keep Orbit in the body. The close control sits at the end edge, with or without a title.

The title is the `h1` role, on one line at 320 in both languages. The sentence is the `body` role in `--fg-2`. Orbit is Feliz after a milestone (the referral, the milestone share and the review request) and Parado in the other offers.

The pinned footer stacks the actions as the result dialog does: the filled action on top, the ghost action under it, both `sm` and full width inside the 420 column, with a 12px gap. A prompt with a third choice adds a quiet ghost action last. Each sheet keeps every action it has. A sheet error takes the sentence slot and never adds a block. At 320 and 375 wide, at the default text size, the sheet fits with no scroll.

## Buttons

`PillButton` is the one pill CTA. Its geometry is shared data in `packages/shared/src/theme/button.ts` so the two mirrors cannot drift.

- **Variants:** `primary` (accent fill, `--fg-on-primary` text, no glow), `secondary` (fg-1 fill, canvas text), `ghost` (transparent, inset 1.5px hairline-strong ring), `destructive` (status-bad fill), `caution` (status-overdue fill). `ConfirmDialog` builds its action row from `PillButton`, never a hand-rolled pill.
- **Sizes:** `sm` is the default for every pill. Explicit `md` is reserved for the single primary action that ends a flow: a form submit, a Wrapped player action, or the full-width action of a mobile overlay. At most one `md` pill renders per view. A size keeps its visible height plus horizontal padding plus label, icon and gap. Small pills extend their hit area to 48px around their existing visible box. Keep the visible edges and action-row gaps unchanged; give clipping or native hit-testing parents room for the extension, and never overlap another target. Never hand-tune per call.
- **Action rows:** two or more pills acting on the same section render through one `ActionRow`, in one size, on one line at the trailing edge with a 12px gap. Ghost actions precede the filled action. Wrap only when the row cannot fit, and retain the trailing edge on every wrapped line. Sheet footers apply this same rule. The result dialog and the prompt sheet are the exception. Each stacks a filled action and a ghost action under it, both `sm` and full width, with a 12px gap. The prompt sheet may add one quiet ghost action under those two. No other surface uses that stack.
- **Per-item actions:** body feedback fills the complete rounded row, including behind sibling trailing actions, while the body is under the pointer or finger. Only the innermost control under the pointer or finger shows a hover or press fill. While a nested or trailing action is hovered or pressed, that action paints its own `--bg-hover` fill and the row stays at rest. The row fill returns when the pointer leaves the action but stays on the row body (#2057). Keyboard focus on the body or on a trailing action keeps the row lit, and the focused action paints `--bg-row-action` on top. While a nested control is under the pointer, the row and its supporting text stay at rest, also under keyboard focus. An action on one list item belongs in that row's own trailing action slot, never in a pill stacked under the item. In Orbit write previews (pending operation card and breakdown suggestion), acting, completed and failed rows keep that slot beside the words when both fit. When they do not fit, the words take the full row width and the slot wraps to a trailing line inside the row (#2048, #2789). Read blocks, the day summary and action chips keep the slot beside the words in every state (#2048).
- **Width, hug by default.** A lone CTA in a wide container caps at about 360px and never spans a desktop content column. Full-width is sanctioned ONLY in: the single primary action of a mobile overlay, a form submit at or below the mobile breakpoint, and a full-screen empty-state primary CTA.
- **Empty-state actions** follow the same action-row rule and hug their labels.
- **Labels are verb-first and 1 to 2 words.** Strip words the surrounding title already carries. A confirmation button repeats the consequence, so the dialog is answerable without reading the body: "Delete habit", never "Yes". A quick option follows the 4-word rule in Voice. The destination action of the result dialog may have 4 words, for example `Ver hábitos de hoje`.
- **One label per CTA intent per surface, and the name survives the whole flow.**
- **Keep submit enabled until the request starts.** Then the submit waits: it is disabled and `aria-busy`, it **keeps the original label** and its size, and its face takes the skeleton treatment (`SkeletonFace`: the `Skeleton` pulse from the same tokens). The label is what tells assistive tech which button is busy. Under reduced motion the face holds the still skeleton tone.
- **A waiting Apple sign-in pill keeps Apple's face.** Apple's sign-in rules fix its colours, logo and title, so on web and Android it takes no skeleton face. It is disabled and `aria-busy`, and it dims to the existing disabled opacity (0.4), as Apple's iPhone control does, with no new token.
- **Third-party sign-in marks keep their own brand colours in both themes; Google uses its 20px SVG with a 10px label gap and 12px horizontal padding.** Apple follows Apple's button rules in [Apple sign-in surfaces](design/apple-sign-in-surfaces.md): a white button on the dark theme, a black one on the light theme, a title at 43% of the button height, and 8% of the button width on each inline edge, so the logo and title stay centred and the title keeps Apple's minimum trailing margin. Both provider pills rest at 44. At large text the Google pill, and the Apple pill on web and Android, wrap the title inside a taller pill that keeps the 22px corner radius, with the mark on the first line; on iPhone the Apple action is Apple's native button at a fixed 44pt, and its title does not wrap.
- **Universal actions use `IconButton`.** Refresh and retry always use `RefreshCw`. Close and cancel, add, edit, delete, share, copy, search, settings, more, back, next, previous and expand use their standard glyphs. The shared platform mirrors wrap `PillButton` with one 48px round target: 44px round paint and a transparent 2px hit extension on every side, a 20px glyph and no resting border. The neutral hover and press fill stays inside that 44px circle, with a resolved 22px radius. Every lone icon action directly below start-aligned text in a column starts its glyph on the text column: `edge="start"` moves the paint back by the glyph's 12px side inset, and the fill extends into the column's gutter. The nearest clipping ancestor gives at least 14px of inline gutter for that move and the 2px hit extension. Centred empty and error states, rows and action rows keep the plain primitive (#2061). Keep disabled, busy, focus and expanded behavior; a busy action retains its accessible name. Web supplies the localized name as both accessible label and tooltip. Android supplies the same accessible name.
- **Text carries contextual intent.** Keep the flow-ending primary action's consequence, required Google and Apple sign-in wording, and contextual requests, choices and destination labels specified by the active drawing. The Metas empty invitation retains its single Create goal pill, primary below 768px and secondary at 768px and wider on both platforms. Wrapped retains labelled Back and Continue pills and its final Download and Share actions in one trailing small action row with 12px gaps. Every sheet footer retains its drawn labelled ghost Cancel before the filled consequence; both use the same small size and horizontal padding. The referral and milestone sharing footers retain their labelled Share and Download consequences, and notification detail retains its labelled destructive Delete. These drawn text exceptions are scoped to their owning components and labels in `local/no-text-icon-action`; other universal actions in those components still use icons. API-key creation uses one plus entry opening scoped and unscoped choices with their existing visible labels because a plus glyph cannot distinguish those actions. Menu and list rows keep their contextual text. A standalone universal action gains no visible label beside its glyph. A permitted text action can carry a leading glyph sized and gapped from its size token.
- **Enforcement:** `local/no-text-icon-action` rejects text buttons using the universal-action labels in either locale, including translated and aliased controls. The [icon action inventory](design/icon-action-surfaces.md) records the paired consumers and retained text boundaries.
- **Press feedback:** `scale(0.96)` on pointer-down over 150ms, `ease-out`, via a CSS transition so a release mid-press returns smoothly. A `static` prop disables it where motion would distract.
- **Orbit never sits on a filled pill or on a `--primary` fill.** The moon is `--primary`, so on a fill it disappears or meets its own colour. A pill that carries Orbit is `ghost`; a filled action carries its label only. `apps/web/__tests__/components/ui/orbit-mascot-fill-sweep.test.ts` enforces it on both platforms.

## Surface rules

Hoje starts with its habit-view switch. In the Hoje view, its single Orbit slot follows the switch,
then the date and habits. The slot chooses an unread
check-in, then returning guidance, then the daily summary, including its loading, retry and free-plan
states. No second insight block belongs below the date. Request actions and composer controls retain the small static face without appended branding. The conversation row keeps its label `Falar com o Orbit` / `Talk to Orbit`.

- **Translucency ladder on dark:** 0.04 card / 0.06 field / 0.08 well / 0.12 elev-2, white-alpha over the canvas. Surfaces stack by alpha, not by lighter hexes.
- **Opaque white cards on light.** Never translucent.
- **Inset 1px hairline rings instead of borders.**
- **No opaque card-on-card on dark, and never a translucent surface stacked on another translucent surface.** Legibility collapses.
- **D34, one separation device per boundary.** Separation uses exactly ONE of a surface step, a hairline, or space. Never two. Space is the default choice among the three.
- **Separator and border are separate roles.** `--hairline` divides content; `--border-control` encloses a control and clears the 3:1 non-text floor.
- **Separation is the container's job, never the row's.** A row cannot know whether it is last, so a row that draws its own rule trails one into a section break. Never stack two hairlines.
- **Blur and glass are never a default or a decoration.** Orbit's ladder is an alpha ladder, not a blur ladder. An animated blur stays at 8px or less, short, one-time, and never on a large surface.
- **Do not use flat grey text on a translucent surface.** The whole dark ladder is translucency, so secondary text on a card takes the next weight step up rather than a dimmer colour.

## Habit list

The painted row owns its background and inset-outline hover transition, using the surface duration in both directions. Body feedback promotes its hairline to the strong token; press and reduced motion are immediate. Sibling control interaction suppresses body feedback immediately. The structural selection checkbox has independent shape-clipped hover and press feedback in checked and unchecked states and restores on exit or cancellation.

- **One quiet metadata flow:** after title and optional description, type leads once with the existing Task/Tarefa or Habit/Hábito words at Geist Mono 12/400. Existing time, status and child-progress tokens retain their order. A parent logged for the selected date shows its next due date as the last visible token, in the same metadata style. The next day reads "due tomorrow" / "volta amanhã"; other days keep the `in 6d` and scheduled-date words. The token shows only on today and never for a finished habit. The title of that parent takes `--fg-3` at rest and `--fg-2` during row hover or press, with no opacity change and no line through it. Every other row keeps the next due date for screen readers only (#898). When that full flow does not fit on one line, the logged parent uses the supporting footer. A nonempty stored checklist appends one decorative ListChecks icon and its actual checked/total count; duplicate entries count independently. Empty checklists add nothing and checking every item never logs the habit. Use the metadata foreground, a 16px icon normally or 24px above 130% text, with stroke width 1.5. Type and checklist counts stay whole, without ellipsis; tokens wrap and the row grows. When the measured inline depth boundary is reached or whole-token width exceeds the heading's text column, reuse the supporting footer and its first-title-line control alignment, restoring ordinary row centring when both width constraints fit at normal text. Primary and selection names expose type and localized Checklist progress once, with visual duplicates hidden.
- **Stored description preview:** the canonical web and Android row renders title, then the existing description flattened by `stripInlineMarkdown`, then existing metadata. Omit the preview and its gap when normalization is empty; preserve the stored source. This explicitly requested person-authored content uses Geist Sans 14/400, line height 1.55, fg-3 at rest and the row's fg-2 interaction promotion, with the existing 4px content-stack gap. At default text it occupies one naturally ellipsized line; above 130% text it permits two lines and grows the row, wrapping oversized prose tokens as a last resort. Titles retain 17px root and 14px child sizes, their word-boundary rules and full-name access. Links and images contribute text labels only; URLs and HTML-looking text remain inert. The body opens the existing detail disclosure with full source and copy; the preview adds no action or request.
- **One row feedback surface:** enabled body hover or press replaces the complete radius-20 row's resting fill with `bg-hover`. Body, completion, disclosure and overflow remain independent siblings; interacting with a separate control paints only that control. Fill clears content by at least 8px inline and 4px vertically, and neighbours by at least 8px. The 28px check and its own fill share the 48px target's centre within 0.5px; at default text that target centres on the actual row, including described rows. Large text retains first-title-line control alignment; parent supporting metadata follows the description at its depth-specific edge.

- **Every habit row owns its bordered body:** current `--bg-card` surface fill plus an inset 1px `--hairline` border, radius 20, including parent and inline child rows. Family grouping adds no second fill or border. Keep 8px between rows inside a family in Hoje, Todos, Geral and filtered lists and 12px between families; habit detail child rows use 12px. The owner standard is “esse e o novo padrao dos habitos” on landing Figma rows `7:72` and `7:84`, file `aLwwyaY3Dtw1NVesAWsNO7`.
- **Panel row height matches across kinds.** A single-row panel is sized to the same row height as a family's parent row.
- The panel is the quietest step so the `--bg-well` emoji squares inside it read as the lighter elevation.
- **Visible levels cascade, then drill for space.** Every visible descendant carries its actual local depth, with one 16px leading step per ancestor after the root's 8px padding. Wells, titles, descriptions, type and supporting metadata share that depth edge once. Positive depths keep the smaller well and dimmer text. The paired lists bound expansion by measured content width and text scale, preserving distinct 48px controls and at least one scaled child-title em of title space, with a 24px minimum. At 320 with 284px of row content, normal text retains depths 0 through 2; 200% text stops at depth 1. The boundary parent's fg-3 disclosure opens the existing drill. Wider contexts may expose further levels within the existing data depth limit. Drill direct children reset to local depth 0; detail children keep depth 1. At the narrow inline boundary, type and metadata use the existing full-width supporting footer, with controls beside the first title line even at normal text size. The drill head carries a round back button, the parent's name and a mono done count; deeper than one level, a home row returns to all habits.
- **Sub-habit rows:** each visible ancestor moves the whole bordered card 16px inward and reduces its width by 16px. Row layout owns that inset; inner leading padding stays 8px at every depth. Keep the smaller well and dimmer text. Drill direct children reset to depth 0; detail direct children use depth 1. **Zero connector or tree lines.**
- **The per-row overflow menu stays.**
- **Habit emoji render in full colour.**
- **There is no habit colour system. Colour-as-data is dead**. D30's curated palette of about 8 habit colours and D31's monochrome emoji tinted by that colour are both **rejected**, not deferred. Reason: the accent is rationed to exactly four roles and every status is already unbound from it and rendered in neutrals, so adding 8 more meaning-bearing colours reopens the "the accent does six jobs on one screen" defect this redesign exists to close. A habit is told apart by its emoji, its name and its check, and by nothing else.
- **A row's status lives in its trailing rounded-square check.** The visible shape is 28px with radius 12 at both depths, inside a separate 48px target. The check and the overflow menu are absent while selection mode is on and return when selection ends. The controls strip keeps its normal width: the selection checkbox takes the place of the check, and an inert, empty spacer fills the rest. With the overflow menu, the spacer is 52px. Without the menu, no spacer renders. A row without a selection checkbox gets a 104px spacer, or 48px without the menu. Entering selection never changes a row's height or text wrap. Done is `--status-done` fill with the canvas-colour check; empty has a 1px `--status-empty` border; overdue takes `--status-overdue`; a bad habit takes `--status-bad` and holds a 16 glyph in that token, a plus to log a slip and an X once the slip is logged, so it never reads as a task to do (#2873). A day the person cannot log keeps its dimmed, non-tappable treatment. A parent carries done-over-total progress around the same perimeter; unfinished progress retains the accent and bad progress retains `--status-bad`. Completed good progress uses the neutral done fill. A good parent that is logged for the selected date uses it too; a logged bad parent keeps its `--status-bad` check. The parent log never logs its sub-habits. One 2px focus outline follows the check shape with a 2px outward offset inside the transparent target; no second indicator appears. Other progress indicators stay circular.
- **A habit row is never frozen and never skipped**. `StreakFreeze` is `(UserId, UsedOnDate)`, so a freeze marks a **day** for a **user** and `Habit` carries no freeze member at all. Frozen renders on the streak day strip inside Progresso and nowhere else. Skipping advances the schedule, so the row leaves the day rather than taking a status; only a flexible habit even writes a log row for it. `--status-frozen` therefore serves the day strip only, and `--status-skip` binds to no habit-row state. No new surface may use it.
- **Never animate the habit list's data while the user is reading or acting on it.**

## Listing

How a collection renders at every size. This is checkable, not a taste call.

| count | rendering |
|---|---|
| **0** | The empty state: `OrbitMascot` at 96 in the compact shell and 128 at 1024 and above, one line naming what belongs here, one primary CTA. Never a blank region and never bare text. |
| **1** | The normal row treatment. Never a special "only one" layout. |
| **few (2 to 7)** | The normal list. No pagination, no search, no count. |
| **many (8 to 20)** | The normal list plus a count in `meta`. Add search only if the item names are user-authored. |
| **too many (21 or more)** | Virtualize or paginate, and show a persistent filter or search. **Never let a wrapping pill row carry it**: the checklist-template pills break at 15 today, and that is the defect this rule exists to stop. |

A collection whose item count can exceed 20 declares its "too many" behaviour before it ships.

## States

**Every component ships its full state set before it is done: default, hover, focus, active, disabled, loading, error, empty, at capacity.** A missing state is an unfinished interface, not a follow-up.

**Anything that can carry an inferred value ships a tenth state, `proposed`.** Its rules live in `## Information architecture`. A form field, a row or a block that renders a machine-suggested value identically to a typed one is a defect, because the person cannot tell what they decided from what was decided for them.

**Every data surface ships the loading / empty / error triad.**

- **Loading:** a skeleton for any operation expected to exceed about 300ms. Below that, show nothing. The exceptions are a region that mounts while its data is pending, which draws its skeleton on the first frame so the first screen never shows a blank region, and a skeleton that already shows, which stays visible when the request key changes while the request is still pending. Never show a spinner. The skeleton is **shaped like the final layout** and occupies the final dimensions, so nothing shifts when data lands. Set `aria-busy="true"` on the updating region.
- **Empty:** a composed invitation to act. It says what this place is and how to fill it, with one clear next action. A search or filter empty state names the query and offers an exit. **Never park persistent information in an empty state**; it disappears the moment content exists.
- **Error:** see **Voice**.
- **Disabled:** use native `disabled` when a control is genuinely unavailable. Use `aria-disabled="true"` only when the control must stay focusable and discoverable, and then block activation in the handler and explain why nearby. Never set both. A natively disabled control cannot carry a tooltip, so the reason goes in visible text beside it.
- **At capacity (the ninth state):** the surface has reached a real boundary, for example a plan limit or a list ceiling. **A boundary is not an error**: it uses neutral tokens, never `--status-bad`. It states the limit and the one action that changes it, and it carries **no upgrade call to action**.

## Voice

**Pillars.** Calm. No shame language on a missed day. No exclamation on success. The one exception is the title of the result dialog, `Pronto!` / `Done!`. Quiet celebration. Describe, never sell. "ADHD-friendly" is allowed; "treats ADHD" is never.

**pt-BR register: "você", plain and warm, never corporate and never slang.** Address the reader directly. "Orbit" is never translated, and it carries `translate="no"` so auto-translation cannot garble them.

pt-BR is written as a Brazilian would say it. A word-for-word translation of the en string is a defect, even when it is grammatical.

**Tone flexes with the stakes:** warm on success, onboarding and empty states; neutral on routine actions and settings; calm and plain on errors and destructive confirmations; serious and explicit on data loss.

**The six Pierre rules**, extracted mechanically:

1. **The product speaks in the first person.** Orbit speaks: "Me diz o que você fez hoje. Eu registro."
2. **Short question, short answer.**
3. **A supporting line explains the MECHANISM, never restates the promise.** Every word is new.
4. **Genuinely colloquial** where pt-BR allows it. Never "otimize", never "potencialize".
5. **Zero exclamation marks.** Confidence, not euphoria. The one exception is the title of the result dialog, `Pronto!` / `Done!`.
6. **A CTA is a plain verb.** "Começar grátis", never "Comece sua jornada".

### Rules

- **Strings stay short:** 1 to 2 words on buttons, chips, tabs and labels. Sentences live only in body, description, empty-state copy, a step question, the Orbit line and the result dialog. A quick option is an answer in the person's words. It may have up to 4 words, on one line at 320.
- **Labels at compact width.** A tab or segment label is one word. A tile caption fits its measured column (about 90 at 320 for three columns). Write pt-BR first. Every app-authored label holds one line with no ellipsis at 320, 360, 384 and 412, in both locales, at font scale 1.0.
- **Large accessibility text.** Above Android font scale 1.3 or web text zoom 130%, up to 200%, an app-authored label may wrap to more lines inside a taller row. It never ends in an ellipsis and is never clipped, and its icon and trailing control align to the first line. Keeping one line there would mean clipping or shrinking text the person asked to be large. **Tab bar exception:** its four labels grow only to the largest shared scale, measured to three decimal places with the shipped Geist fonts and Android’s whole-pixel font-size rounding, at which every label in both locales fits whole on one line in an 80px tab at width 320 (1.25). Above that cap, long press displays a centred icon and the label at the person’s full text size until release; keyboard focus above the cap shows the same viewer until blur or Escape on web, keeping focus on the tab; a normal tap still navigates. The full accessible label is retained. This follows [Apple’s large content viewer guidance](https://developer.apple.com/documentation/uikit/uilargecontentviewerinteraction) for tab buttons that must remain small to preserve room for app content. Other labels keep the rule above.
- **Say it once.** No header restating the intro beneath it. Each element does exactly one job.
- **Ban supporting copy by default.** Do not add a subtitle, a helper line, or a descriptive sentence beneath a heading, a label, a card, or a settings row. Prefer one concise, self-explanatory heading. Add supporting copy only when the owner asks for it, or when it genuinely prevents a misunderstanding or an error, and **never** to restate the heading above it. **The form-field carve-out is explicit and survives unchanged:** an input still carries a visible, persistent label, and its helper text still lives in the markup, per "a placeholder is never a field's only label" in **Accessibility**. The two rules are not in conflict, because a field label is not supporting copy.
- **The Orbit line is the one sanctioned supporting sentence.** It is one sentence, at most two lines at 320 at the default text size, in the first person. It sits beside Orbit at 48, or under Orbit at 96 and 128. A view has at most one Orbit line.

  Orbit may speak only to do one of four jobs:
  1. Say what it understood from the person's last answer.
  2. Explain what the control in focus does, when the label cannot.
  3. State one fact about the dates or the data on screen.
  4. Name a state: offline, at capacity, error, empty.

  The line never restates the question, never sells, never counts misses and never uses guilt. When no job applies, the line is absent and the block closes up. Outside the conversation the line comes from the device and spends no message.

  **Announcement.** The mascot is decorative and hidden from assistive technology. The line is text. On a step change, focus moves to the question, and the line is the description of that question (`aria-describedby` on web, the hint on Android). A screen reader hears the question, then the line, once. When the line changes with no step change, one polite status region announces it. That region exists empty before its first update, and it waits for a 1 second pause in typing. The line never takes focus and never uses `assertive`. A state change of the mascot is never announced.
- **Name every control by what the person controls**, never by how the system is built.
- **A field asks a question in the person's words.** The question is the visible label and the accessible name. A system noun never stands alone as a label, a heading or a list title. Where the noun is the product's term, the question introduces it, and the Orbit line explains it by what it does. pt-BR is written first.

| System label | Question (pt-BR) |
|---|---|
| Título do hábito | O que você quer fazer? |
| Quando | Quando? |
| Horário | Tem hora certa? |
| Lembrete | Quer que eu te lembre às 8:00? |
| Resumo | É isso? |
| Tags | Quer juntar com coisas parecidas? |
| Checklist | Tem passos dentro disso? |
| Sub-hábitos | Quer dividir em partes menores? |
| Meta | Isso ajuda em alguma meta? |
| Data final | Tem data para acabar? |
| Descrição | Quer anotar algo? |
| Hábito a evitar | É algo que você quer largar? |
- **A settings toggle is labelled for its ON state.** "Send read receipts", never "Don't send read receipts". Link directly to a referenced setting rather than describing the path to it.
- **One capitalization policy per element type.** Sentence case is the default. **Store copy in natural case and control presentation with `text-transform`.** Never type UPPERCASE into a string.
- **A multi-step flow uses one vocabulary.** Pick "Continue" or "Next" and keep it.
- **Link text carries standalone meaning.** "Read the billing docs", never "Click here" or a bare "Learn more".
- **Errors say how to fix, next to where it broke.** Plain language, active voice, no blame, no humour, no bare code, no "Oops". Phrase hints positively and show them before the mistake. A validation error never clears the input. If the same error keeps firing, redesign the interaction rather than rewording it.
- **Reserve confirmation dialogs for genuinely destructive, irreversible actions.** A confirmation names the specific action and its consequence, never "Are you sure?". The result dialog is not a confirmation. It asks nothing.
- **Never invent precise-looking numbers.** A figure comes from real data, is explicitly marked mock in the markup, or does not ship.
- **Never build a sentence by concatenating fragments around a variable.** Word order changes per language. Use full templated strings with pluralization.
- **Match the verb to the input device**: "tap" on mobile, "click" on web with a pointer, "select" when both are possible.
- **No em dash and no en dash** anywhere in copy, code, or this document. Use a comma, a period, or a hyphen.

### The banned-word set

Enumerated and greppable, so `/deslop` can execute it over 2,905 i18n keys without a taste call. Each entry declares its scope. **microcopy** = i18n string values. **long-form** = the landing page, ADRs and store copy. **both** = everywhere.

| # | pattern | scope |
|---|---|---|
| 1 | `!` on a success, completion or celebration string, except the result dialog title `Pronto!` / `Done!` | both |
| 2 | "It's not X. It's Y." and every binary-contrast frame | long-form |
| 3 | "not just X, but Y" | long-form |
| 4 | Throat-clearing openers: "In today's world", "Let's face it", "The truth is" | long-form |
| 5 | Faux-insight setups: "What nobody tells you", "Here's the thing" | long-form |
| 6 | Colon reveals in a heading: "One habit: everything changes" | long-form |
| 7 | Importance puffery: "crucial", "pivotal", "vital", "essential", "game-changing" | both |
| 8 | "delve", "leverage" (verb), "harness", "unlock", "elevate", "empower", "supercharge", "seamless", "robust", "cutting-edge", "revolutionary" | both |
| 9 | Weasel attribution: "experts agree", "studies show", "science says" | both |
| 10 | Fake-strong verbs where a plain one exists: "utilize" for use, "commence" for start | both |
| 11 | Synonym cycling for one product noun across a surface | both |
| 12 | Negative listing: "no fluff, no gimmicks, no nonsense" | long-form |
| 13 | Dramatic one-word fragmentation: "Simple. Powerful. Yours." | long-form |
| 14 | Mechanical rule of three in a single sentence | long-form |
| 15 | Title-case headings | both |
| 16 | Boldface used for emphasis inside running body copy | long-form |
| 17 | Em dash and en dash | both |
| 18 | "Oops", "Uh oh", "Whoops" | both |
| 19 | "Are you sure?" as a confirmation body | microcopy |
| 20 | "Click here", "Read more", bare "Learn more" | both |
| 21 | "the user" in reader-facing copy | both |
| 22 | "otimize", "potencialize", "maximize" (pt-BR) | both |
| 23 | "Comece sua jornada" and journey framing | both |
| 24 | A descriptive subtitle restating the heading above it | both |
| 25 | "treats ADHD", "cures", "fixes your brain" | both |

**The structural tells do not apply to UI microcopy.** A button label has no narrative shape. Scope explicitly stating the theme, dialogue used for philosophical debate, and flat event escalation to long-form only.

## Desktop density & orientation

- At the desktop breakpoint, content composes **horizontally** where the surface calls for it. Calendário keeps one centred column inside the 740px content cap.
- **The main content column caps at about 740px and is centred.** Narrower page columns also centre within their available shell container, retaining their caps and 16px child insets (#1570). Child text and figures keep their start alignment.
- **The right stats rail is deleted** (D69). Progresso owns the question it was answering, and two surfaces competing to summarise is what made it read as raw. The full-screen conversation replaces the destination in the centred content column on wide web.
- **Sidebar:** on the canvas background with a hairline as its only separation. The lockup and the notification bell share the first header row, with the bell at the trailing edge and vertically centred on the lockup. The theme action starts the control row below, aligned with the lockup's leading edge, and the collapse action stays at the trailing edge; the bell and collapse align at their trailing edges. Each uses IconButton's 44px round paint, centred glyph and transparent 2px hit extension, with at least a 12px paint gap and at least 8px from feedback to the lockup or sibling fill inside the existing 232px rail. In the 96px collapsed rail, theme comes first, followed by collapse and the bell in a centred vertical stack. Theme shows the target mode: sun in dark mode, moon in light mode. Compact web and Android place that same action immediately before the bell in every tab's 48px header row. Perfil preferences has no theme selector (#1881). The create button and compact account row stay grounded at the bottom. The account avatar centres on the adjacent name and email lines, with no reserved blank line or extra gap; loading reserves the same height as a one-line name and email.
- Primary app sections are one click away in the desktop sidebar.
- **Desktop shell window bar (#2132):** the Windows desktop app has no native title bar. One 48px bar on the canvas colour, with no line, holds the menu action at the start, the drag area, and minimize, maximize or restore, and close at the end, each as `IconButton` at 20px, and the close hover fills with `--status-bad`. Windows paints no menu bar on a window without a native frame, so the menu action (`dots-vertical`, named Menu) opens the shell's own native menu as a popup under it, with the same items and states. On Windows, a right-click on the drag area or on the menu action opens the window menu at the pointer, as a native caption does, and a right-click on minimize, maximize or close opens nothing, as a native caption button does (the context menu key opens the window menu under the focused action). A right-click opens no menu on macOS, and the webview page menu never opens over the bar. The macOS shell hides its title strip, keeps the traffic lights at the start of the same bar and keeps its system menu bar, so it has no menu action. On macOS, one press and drag on the bar moves an inactive window. On both platforms, a document that draws no bar gets the native title bar back. The bar is one more top inset: under the shell's root marker, `--safe-top` is the larger of the safe area and the 48px bar, so every surface that clears the safe area, in normal flow or fixed to the viewport, starts below the bar once. The throttle screen is a modal dialog over the whole page, so it draws its own bar. Web in a browser tab and mobile draw no bar. It belongs to the navigation chrome divergence below.
- **Never hide core functionality at a breakpoint**, and keep one information architecture across every context. Adapt the layout, not the feature set.
- **Match a feature's flow shape to its neighbours**, not just its surface.
- **In the compact shell, a sheet or menu is the first home for secondary content.** Keep one visible, labelled entry for it. A menu or sheet closes before the next sheet opens; a confirmation dialog over a sheet stays allowed, per the Overlay dismissal contract. At wide width, inline progressive disclosure comes first.
- **Do not overload the entry point.** The first screenful is a table of contents, not the whole book.

The sidebar surface inventory covers four compositions: (1) the expanded header with the bell beside the lockup and theme at the leading edge and collapse at the trailing edge of the control row below; (2) the collapsed rail header with theme, collapse and the bell stacked; (3) the expanded account row while loading and with a short name, a wrapped name or an oversized token, with and without an email; (4) the collapsed account avatar and its loading reservation. Search, Orbit, the four destinations and create retain their behavior and content in both sidebar states. Android uses the enumerated navigation-chrome divergence below.

### The allowed shell divergences, enumerated

Exactly these three, and nothing more. Everything below the shell stays parity-bound.

1. Navigation chrome: sidebar with its conversation row (wide web) versus the four-tab bar (compact web and Android).
2. The command palette and keyboard shortcuts.
3. Hover affordances on that shell chrome.

**The desktop stats rail was the fourth and is deleted** (D69). The list got shorter, which is the
only direction it is allowed to move without a decision.

The conversation opens full screen on both platforms, so it is not a divergence.

**Any new divergence found during canvas work comes back as a request, never as a judgement call.**

### Stacking

One semantic z-index scale, shared across both platforms. Overlays stack on a named tier, never a hand-picked number.

Six tiers ascend: `dropdown` (1000) < `sticky` (1100) < `modalBackdrop` (1200) < `modal` (1300) < `toast` (1600) < `tooltip` (1700). Plus two carve-outs:

- **`celebration` (1500)** sits just below `toast`.
- **`tourSpotlight` (1400)** sits above `modal`, because a tour points AT modals.

Local sibling stacking stays local: `z-[1..9]` or `zIndex: 1..9`. The one banned thing is the arms-race literal.

## Sub-screen navigation

Every sub-screen shows a visible back affordance, on both platforms and at every breakpoint. Hardware or browser back is never the only way out.

**Wayfinding.** Every screen answers: where am I, where can I go, what is there, and how do I get out.

**On a client-side route change**, update `document.title` to the new context (most specific first) and move focus to the new view's `h1` (given `tabindex="-1"`) or to `main`. Restore scroll position on back and forward navigation; scroll to top on forward navigation. Web only.

## Motion

Motion preserves spatial consistency during navigation and prevents jarring overlay changes. Actions and data updates take effect immediately; movement never queues a tap or postpones a mutation.

### Whether (the gate)

**Gate every animation on its cause.** Motion that answers the person is on, on every surface. Motion that plays with no cause is limited to three things: Orbit's idle loop, the skeleton pulse, and the pending-reply dots.

| Cause | Motion | Tokens |
|---|---|---|
| keyboard shortcut, command palette | instant | `motionDurations.instant` |
| press on any control | scale 0.96 | `orbitalMotion.press` |
| select an option, a day, a segment, a row | ring and fill settle | `motionPresets.selection` |
| log or complete | the check pops inside its own 28px shape | `motionPresets['success-feedback']`, `orbitalMotion.completion` |
| skip, or a row leaves the day | that row exits; the gap closes | `motionPresets['list-exit']`, `motionDurations.base` |
| step change in a flow | the steps slide in the step direction; Orbit's ring turns once | `motionDurations.slow`, `motionEasings.standard` |
| date, week or month page | 12px slide and fade; Orbit's ring turns once | `motionLayerTiming.routeShift`, `motionDurations.route`, `motionEasings.enter` |
| tab change, route push | as today | `tab-switch`, `route-push` |
| open and close | as today | `sheet`, `dialog`, `menu`, `toast` |
| a value changed since the person last saw it | one sweep or one roll | `motionDurations.slow`, `motionEasings.standard` |
| the person speaks while the composer records | each waveform bar changes height with the voice level, with `scaleY` and no spring | `motionDurations.press`, `motionEasings.standard` |
| earned moment, first run | the delight budget, and Orbit's hop | `motionDurations.celebration` |

The state changes first. Motion follows it, and motion never delays a press or a mutation.

**The recording waveform** is feedback to the person's voice. The stop control ends it, so it meets the 5 second pause rule. Under reduced motion, each bar still follows the level with no tween, and the row does not scroll.

### Orbit's motion

**The idle loop** is a blink, a slow ring tilt and a moon orbit. It runs only at 48, 96 and 128. The planet does not move, scale or bob. The ring tilts at most 5 degrees each side of rest. The moon passes behind the planet. The loop draws at most 30 frames per second. A view has at most one live Orbit, except a view that shows the conversation entry: there the entry and every Orbit line run the loop together, and every other Orbit is still. An Orbit inside a button is still, except the conversation entry, an Orbit line on its view, and a small face whose Orbit read runs: that face plays the small face read motion (Identity), which runs on its own clock and takes no live slot.

**The loop pauses** when Orbit is off screen, when the app or the tab is in the background, when an overlay covers it, and when `Orbit em movimento` is off. An overlay never covers the Orbit inside it: the top overlay may hold the one live Orbit of the view, as the result dialog does, and every Orbit under that overlay pauses. No live Orbit sits inside a conversation thread; a mascot there is still. An Orbit off screen gives the live slot to the next Orbit in view, on web through the viewport and on Android by measuring the mascot in the window. Each of these pauses applies to each Orbit on its own, so an Orbit line off screen stops while the entry runs. Every running Orbit reads one shared clock on one 30 frames per second grid, so the entry and an Orbit line draw the same pose, and an Orbit that comes back into view takes the current pose. Reduced motion keeps every Orbit still.

**The ring turn.** When the person causes a step or a page change, the ring makes one full turn and the eyes widen through it. A new change in that time retargets the turn. Turns never queue.

**The hop.** In the happy state, on the result dialog and the four celebration triggers only, Orbit rises once and returns, with a squash of at most 6 percent. It is a keyframed arc, not an easing. It never repeats.

**Reduced motion.** No loop, no turn, no hop and no eye travel. A state change is an instant face swap. Each of the five states stays readable as a still face.

### Shared motion tokens

`packages/shared/src/theme/motion.ts` owns both platform adapters. Durations are milliseconds;
web converts them to seconds only at the animation boundary. These tokens also serve row,
list and conversation motion. No component owns a parallel timing scale. Orbit's timings live in a `mascotMotion` block in the same file: blink interval 4200, moon period 5000, tilt period 6000, ring turn 900, frame interval 33.

| Token | Value and purpose |
|---|---|
| `motionDurations.instant`, `micro`, `press`, `fast`, `base`, `slow` | 0, 120, 150, 160, 220, 280; instant, small fades, presses, menus and tabs, overlays, staged movement |
| `motionDurations.route`, `routeExit`, `overlay`, `toast`, `conversation` | 220, 165, 220, 220, 220; semantic consumer names |
| `motionDurations.listStagger` | 36; bounded list sequencing |
| `motionEasings.standard`, `enter`, `exit`, `linear` | cubic-bezier(0.2,0,0,1), (0.16,1,0.3,1), (0.4,0,1,1), (0,0,1,1) |
| `motionSprings.soft` | stiffness 260, damping 30 × √(260/220), mass 1; 0.390s response with the same damping ratio |
| `motionSprings.snappy` | stiffness 320, damping 34, mass 0.9; compact controls |
| `motionSprings.sheet` | stiffness 360, damping 38, mass 1; finger release settlement |
| `motionSprings.completion` | stiffness 380, damping 37, mass 0.9; earned state feedback |
| `motionLayerTiming.routeShift`, `tabShift`, `toastLift`, `conversationShift` | 12, 10, 14, 12px; direction and hierarchy |
| `motionLayerTiming.backdropEnterDelay`, `panelEnterDelay`, `panelExitLead` | 0; no staged wait before an action becomes available |
| `sheetDrag.dismissDistance`, `dismissVelocity`, `projectionSeconds` | 96px, 700px/s, 0.15s; dismiss on distance or projected momentum |

`resolveMotionPreset` names tab, route, sheet, dialog, menu, toast and list scenarios.
Tabs enter in 160ms and exit in 120ms. Routes enter in 220ms and exit in 165ms.
Sheets and dialogs enter in 220ms and exit in 160ms; menus use 160ms and 120ms;
toasts use 220ms and 160ms. Reduced motion has zero travel and unit scale, using
an instant change or a fade of at most 120ms. A live preference change settles motion.
Springs must not overshoot. Keyboard navigation and the command palette remain instant.
After the first paint, a theme change cross-fades only when the applied mode differs from the mode on screen. The fade uses `motionDurations.theme` (220ms) with `motionEasings.standard` on web and mobile. Each platform derives the fade from the change itself: web reads the root mode class, and mobile compares the previous scheme and mode. No caller requests or skips the fade. The rule covers a chosen theme, its rollback after a failed save, a profile theme from sign-in or another device, and first-run detection. An apply that keeps the mode on screen, such as a same-theme sign-in, is instant. The web class or mobile overlay ends with the fade. The first paint applies the theme at once, and under reduced motion every theme change is instant on both platforms.
Native stack and TrueSheet use platform transitions, gesture velocity and dismissal completion;
the operating system owns native timing where the library exposes no duration or spring.
Web sheets follow the grabber and settle with the shared sheet spring; a failed or cancelled
drag returns to rest. Sheet content remains scrollable and controls respond during entry.

**Daily streak feedback is state indication, once per day.** One panel occupies the existing
shell notice slot above the bottom chrome, leaving every underlying control interactive. Daily inset
and gap are 16px and 12px; milestone and other fact inset and gap remain 24px and 16px.
The 48px identity is Orbit in the happy state, still, at 48 with no surrounding ring, using the shared mascot tokens. Orbit carries the notice identity.

| Phase | Purpose | Normal motion | Reduced motion |
|---|---|---|---|
| Enter | Preventing a jarring change | Fully opaque panel, +12px to 0 in 280ms, ease-out | Final panel immediately |
| Daily figure | State indication | Old/new figures cross-fade and move 12px within one clip on the 280ms timeline; the logo stays still | Final figure, unit and logo |
| Hold | Static fact | Final value and quiet localized day unit, no movement | Same fact |
| Exit | Preventing a jarring change | Live presentation to +12px and opacity 0 in 220ms, ease-in | Immediate removal |

The daily figure is display 28px with tabular numbers. Reserve both figures before movement;
never animate layout dimensions. Static resting styles carry the final fact. At 200% text the
panel grows and text may wrap without clipping the figure, unit, label or distinct 48px close.
Only daily eligibility proves the previous value; milestones retain their complete final sentence.
Other earned facts remain manual and acquire neither rolling figures nor an automatic deadline.
Both platforms use the same still logo in the shared notice composition.

Daily automatic exit begins at 2280ms and retains its layout reservation through 2500ms. Hover
or keyboard focus pauses that deadline, including during automatic exit: cancel the exit and its
fallback, settle visibly and keep observing the retained container. Restart a fresh 2500ms schedule
only after every pause reason ends. Close stays available during entrance. Manual dismissal is
committed; repeated close or subsequent hover cannot restart it. Keep the actual departing queue
item active until completion, with one exact-ID, account-generation-guarded, idempotent path shared
by animation completion and a bounded exit-deadline fallback. Cancel every callback on unmount,
account replacement or invalidation; privacy and invalid facts take precedence over exit continuity.

Reduced motion has no translation, scale, numeral change or delayed manual removal. A live
preference change settles a held fact without resetting its deadline and completes a pending exit
immediately. Hiding or backgrounding settles cosmetic movement without a new pause reason. Preserve
the valid deadline and compare the clock on resume: expired daily facts complete immediately,
remaining facts stay static and manual facts gain no expiry. Never replay entry or announcements
for the same ID on refresh, theme change or resume.

One initially empty polite atomic region announces the localized final fact once. Animated
fragments and the ring are decorative; retain an accessible static description and an accessible
close. Arrival and automatic expiry never move focus. After manual keyboard close, hand off only
when the close still owned focus: to the next close, a connected origin, or the stable shell main
target. Never restore focus across accounts. Native keyboard focus requires separate TalkBack
verification. There is no glow, gradient, confetti, looping or exclamation, and no additional
Android haptic. Milestone days show only their milestone panel; queue priority and receipts remain.

**Every animation must name its purpose from this closed list:** feedback · spatial consistency · state indication · preventing a jarring change · explanation · presence (Orbit's idle loop only) · delight (rare/first-run tier only). **If you cannot name it, delete it.**

**Never animate data the user is trying to read or act on.**

**When motion is wrong, fix it in this order and stop at the earliest move that works:** (1) delete, (2) reduce, (3) fix the easing, (4) fix origin or physicality, (5) make it interruptible, (6) move it to the GPU, (7) make timing asymmetric, (8) polish. **Deleting outranks tuning.**

**Delight amplifies, never blocks.** Under about 1 second total, never delaying core functionality, always skippable, and rationed to earned moments.

**Motion is never the only feedback channel.** Every animated state change also carries a static cue: a colour change, an icon swap, or a label.

A control that waits for its own request (a button, a check row, a checkbox) keeps its label, its glyph
and its size, is disabled and `aria-busy`, and its face takes the skeleton treatment (`SkeletonFace`).
Standalone mark-only Orbit actions keep their busy announcement. A control whose small Orbit starts an Orbit
read takes no skeleton face while the read runs: the Orbit plays the small face read motion (Identity) and the
control stays `aria-busy`. Under reduced motion or with `Orbit em movimento` off, that Orbit stays still and the control takes the still skeleton tone. The date field face has no control face, so it only stays still. That covers the form fill actions for emoji and tags, the ask action of the form, the
offer actions of the conversation that send a request, the proactive action, the date field face and the suggest date retry of the reschedule card. In a guided flow, Orbit in Pensando is the running
feedback, and the primary action waits as above. Composer send retains its upward arrow while a reply runs; the pending reply owns running feedback and a separate Stop reply control remains reachable. An idle action carries no looping status animation, including
while focused (#1607, #1668). Orbit's idle loop is not a status animation. It never runs inside an action, except the conversation entry and an Orbit line on its view. The small face read motion is the busy feedback of an Orbit read, not an idle loop.

**A high-frequency interaction responds on pointer-down.** Its state change is instant. Its motion plays after the state change and is interruptible. Never a full entrance on a hover or a keystroke. A keystroke may move Orbit's eyes. It moves nothing else.

### Hover, and why it is not governed by the frequency gate

**A clickable thing with no hover state is a defect.** A hover transition is feedback, not decoration, so the frequency gate does not suppress it: the gate subtracts animations that play at you, and a hover state answers you. Every interactive element carries one. Hovering a nested control never keeps its parent card's hover active.

**A hover reads slower than a press.** The durations below are deliberately longer than the movement scale: a press is a confirmation and wants to be immediate, while a hover is an invitation and wants to arrive. Use the durations below.

| target | duration | what changes |
|---|---|---|
| a surface (row, card, panel, list item) | **380ms** | background goes to `--bg-hover`, and its hairline to `--hairline-strong` |
| a control (button, chip, segmented control, icon button) | **240ms** | fill or label colour only |
| a web text field | **240ms** | inset perimeter ring retains `--border-control` (`#6E6E72` dark, `#89898D` light), preserving the 3:1 boundary |
| a link | **380ms** | colour, plus an underline scaling from the leading edge |

Web text fields keep the hover transition on the base perimeter rule, behind
`@media (hover: hover) and (pointer: fine)`. Disabled fields and fields holding focus do not
hover. Focus takes the inset 2px `--primary` ring immediately. Validation rings keep their
error treatment. An autofilled `Input` keeps its overlay perimeter unchanged on hover.
The OTP cells share the real input's hover and disabled state; focus leaves only the active
cell with the focus ring. A field wrapper suppresses hover over its interactive buttons.

Neutral control hover, press and focus fills use `--bg-hover` (`bgHover` on Android), clipped to the
control's own shape at its own radius. **The fill never touches its content**: it extends at least 8
past the content on the inline axis and at least 4 on the block axis. Text that needs a fill is a
control and takes a control's shape. Primary-filled actions use `--primary-hover` on hover and
`--primary-pressed` (`primaryPressed` on Android) on press. Press fills remain visible beside scale
feedback, including when reduced motion suppresses the scale.
Interaction fills and focus rings stay inside the control's laid-out box. An outward extension
may use only the gap to the nearest neighbour minus 8px. Keep at least
8px between the painted fill and neighbouring content, including the page column edge.
A blurred elevation shadow with zero spread is depth, not fill paint, so the guards do not
measure it. A spread ring is fill paint.
`INTERACTION_FILL_CLEARANCE` in `packages/shared` owns that clearance for both platform guards.
Reserve the extension in layout; a negative inset never grants permission to overlap.
Typed sheet titles remain plain headings while their full text fits the two-line clamp.
Only measured truncation adds an expand and collapse control, with the full accessible name,
expanded state and separate full text in the sheet body. The collapsed heading remains measured
on resize and title change, including while expanded. Its fill hugs the text box with the existing
8px padding and radius 12, one inset focus indicator and clearance from Close. Web adds no native
title tooltip. Both platforms use the shared PersonalText measurement.
Grouped list rows inset their paint and single focus indicator by 8px without reducing the target.
Month-navigation controls reserve clearance inside their unchanged targets. Composer actions keep
the same gap between their targets. Touching calendar day rows inset their paint by 8px. Their body opens the habit detail for the selected date and reuses Hoje's emoji tile and monogram fallback; the 46px well and 12px block insets give short rows a 70px resting floor. The completion control remains independent. The title-only sheet is removed under #1858; habit detail supplies the full title. A labelled recurring switch at the top of the selected-day list shares the Options preference and filters its completion count.
Measure painted fills and visible text or graphics, excluding transparent hit areas.
Every icon-only glyph stays centred within 0.5px of its own painted surface on both axes.
Geometry checks measure the 44px icon paint separately from its transparent 48px hit target.
Personal checkbox fills centre their 24px glyph inside 40px paint with 8px internal padding.
Their existing comfortable 56px target reserves 8px around the paint. Calendar-day controls
retain their 24px layout width, with 16px transparent hit extensions and a 16px label gap.
Calendar chevrons use the shared 44px ghost action with a 48px transparent target.
Geometry assertions include its transparent extensions when enforcing the 48px target floor.
Web `today-shell` and `calendar-options` reserve the full 48px bell row height,
matching the shared destination header.
Android `navigation/notification-bell` places its unread badge beside the shared icon action
in a local unclipped wrapper. Its count stays in the single action's accessible name.
The 44px centred paint, transparent 48px target and
8px neighbour clearance remain unchanged; the badge text scales with the system setting.
Web small icon actions already allow visible overflow, so their badge stays within the button.
Web `today-shell` and Android `today-date-control` retain 8px gaps between header action fills.
The month picker keeps 32px paint width around its 16px glyph, with 48px paint height
and transparent inline extensions to 48px. Its group reserves 8px between paints and
4px trailing padding so the next chevron target remains separate. Header back controls reserve an 8px title gap. Chip focus stays inset.
The paired owners are `ui/check-row`, `ui/app-bar`, `ui/icon-button` and calendar `calendar-shell`; web chip
focus geometry belongs to `app/globals.css` and mirrors the native inset focus primitive.
Android day-detail disclosures use the shared 8px paint inset even when logging is unavailable.
The Android composer measures both its ordinary and allowance placeholders at enlarged text,
retaining the same field height through allowance transitions, as the web input grid does.
A dense composite whose cells cannot reserve 8px paints feedback on its own mark instead of a
cell box. Bar charts change their own bar to the selected-bar foreground on hover or held press;
one inset keyboard outline follows the focused column's live `:focus-visible` state on web, including forced colors. Android retains the padded moving readout indicator. Full-height transparent radio targets,
selection, arrows, Home/End and Android accessibility actions stay unchanged, with every column
visible and no horizontal scrolling. Month and range feedback and position rings use the existing
34px discs. Their centres distribute across the row to retain 8px gaps inside unchanged transparent
full-column targets. The paired owners are listed in `design/interaction-fill-surfaces.md`.
Below 364px on web, the calendar destination's month and range grids reclaim exactly 4px
from their trailing inset, changing it from 16px to 12px. The leading gutter stays 16px.
The frame stays inside its containing column: a 316px shell client leaves a 288px grid
for seven 34px discs at 320px, without horizontal overflow. The shell retains its usable
4px scrollbar and stable gutter; compact calendars inside Orbit keep their containing width.
Habit history's past, future, unavailable and loading branches use the same distributed
34px disc allocation on both platforms, preserving their transparent column widths.
Read-only label rows retain each complete label while trailing choice groups shrink and wrap.
Web menu item focus remains inset in its existing row fill. The shell isolates page stacking
beneath portalled menus so a floating action cannot cover an opened menu item.

A control with an opaque resting fill layers `--bg-hover-opaque` over that fill; dark resolves
to `--bg-hover`, and light uses the stronger opaque-control hover value.

- **Hover is its own surface role and is never borrowed from the elevation ladder.** The ladder's steps are sized for stacking, not for being seen against one particular resting surface. `--bg-elev` against a resting `--bg-card` is **1.09:1**, which reads as nothing on a near-black canvas; `--bg-hover` is **1.26:1** , which reads. **A hover step must clear 1.25:1 against the surface it replaces.** If a role has no token, add the token rather than borrowing one whose value looks right today.
- **Only an interactive surface gets a hover state.** A static card that lights up under the pointer advertises a click that does nothing. This is the "controls distinct from content" rule read in the other direction, and it is the more common half to get wrong.
- **A container suppresses its own hover while the pointer is on an interactive descendant.** Otherwise a button inside a card lights both, and the pointer appears to be in two places at once. On web, `:hover:not(:has(button:hover, a:hover, [role="button"]:hover))`.
- **Declare the transition on the base rule, never inside `:hover`.** A transition declared inside `:hover` applies on the way in and not on the way out, so the state arrives smoothly and snaps away. That single mistake is most of what makes an interface feel cheap.
- **Hover moves exactly one step.** One surface level, one colour step. Two simultaneous changes read as a different component, not the same one under a pointer.
- **Hover never uses `transform`.** Transform belongs to press. A card that lifts on hover is the SaaS-template tell.
- **Name the properties.** Never `transition: all`.
- **Gate hover behind `@media (hover: hover) and (pointer: fine)`**, so a touch tap does not latch a hover state that then sticks until the next tap elsewhere.
- **Easing is `--ease-standard` in both directions** for a colour change. Reserve `--ease-out` for anything that moves.

### How

- **Transform and opacity only**, named explicitly. Durations 160 / 220 / 280.
- **Use CSS transitions for interactive state changes** so they retarget mid-flight. Reserve keyframes for one-shot staged sequences.
- **Quiet motion travels 10 to 20px, not 40px.** Shorten the distance before weakening the easing. A flow step below the `sm` boundary is the exception. Its steps share one track and travel one track width. At `sm` and above a step uses the 12px shift.
- **Motion must be interruptible.** Retarget from the element's live presentation value on interrupt, and never lock out input while a transition runs.
- **Never animate an entrance from `scale(0)`.** Enter at `scale(0.95)` plus `opacity: 0`.
- **Exits are faster and softer than entrances** (about 75% of the entrance duration), using a small fixed translate.
- **Mirror `exit` against `initial`.** A reversible transition exits along the path it entered.
- **Easing by direction:** entrances ease out, exits ease in, view and mode transitions ease in-out, state changes use `--ease-standard`.
- **Linear easing is reserved for honest time representation** (progress bars, loading, scrub).
- **Springs are critically damped, damping ratio 1.0, response 0.3 to 0.4s, no overshoot.** There is no bounce and no elastic curve in Orbit. This is a deliberate hardening of the source rule, which permits a bounce on momentum-carrying gestures; Orbit does not. Orbit's hop is a keyframed arc on the mascot only. It is not an easing, and no other element may copy it.
- **Trigger-anchored overlays** scale from their trigger via `transform-origin`, never from centre. Modals stay centred.
- **Directional slides preserve hierarchical navigation** and ordered sequences. Tabs combine a 10px directional shift with a short cross-fade.
- **Press feedback** is `scale(0.96)` on pointer-down, never on release, and stays continuous for the whole duration of a drag or sheet gesture.
- **Press feedback uses `motionDurations.press` (150ms) on both platforms.** The check and the drill-back control scale on that token, and reduced motion removes the scale.
- **The press scales the face, never the target.** The paint and the content scale; the press target keeps its laid-out box, so its hit area and its focus ring stay whole. Web keeps the hit area on the unscaled `.press-hit-layer` (and the hit layers of the chip and the icon button) and draws a pressed control's focus ring there; Android's `MotionPressable` scales a face inside an unscaled target. On web the press target owns its scale: no box scales while it holds the pressed target (a text beside it presses as a `peer`), and the target never clips its overflow, because the clip cuts the hit layer back to the pressed face. Every web press scale class carries `motion-safe:`.
- **A selection ring takes no layout.** A selected option, day, segment, chip or row draws its ring inset in its own shape, so a selection never moves the content.
- **Logging a habit plays the `completion` feedback once.** The check settles from `scale(0.92)` to 1 on `motionSprings.completion`, with no overshoot. It plays only when a mounted check turns done while the date, search and filters stay the same, never on first render or with a list scope change, and reduced motion plays nothing. The `celebration`, `completePop`, `completeSpark` and `orbitalMotion.completion` tokens have no role and do not exist.
- **Search, filters and a background refetch never remount, dim or move the Today list.** The content fade runs once when the view or the account changes. A date change runs only the date slide.
- **A reorder moves on the `soft` spring on both platforms.** The web drag adapter converts its response (390ms) to the one CSS transition `dnd-kit` accepts, with the `enter` easing. A sub-habit group changes height at once and moves only `opacity` and `transform` on expand.
- **Respond on pointer-down, not on release.** Audit every debounce, artificial timer and transition wait on the input path.
- **Gate hover-triggered motion behind `@media (hover: hover) and (pointer: fine)`.** Web only.
- **Stagger group entrances 30 to 80ms per item**, cap the total at about 500ms, and never block interaction while it plays. Do not stagger a routine, high-frequency interaction.
- **`AnimatePresence mode="wait"` nearly doubles perceived duration.** Halve each element's duration when using it. Use `mode="popLayout"` for lists.
- **Use `initial={false}` so a stateful element does not animate its default state on first render**, and verify a full refresh still looks right; do not apply it where the component relies on `initial` for a genuine first-time entrance.
- **An icon state swap cross-fades** at `opacity` 0 to 1, `scale` 0.25 to 1, `blur` 4px to 0, with `bounce: 0`. Import from `motion/react`, which is what this repo installs.
- **Pause looping animations when their element is off-screen.**
- **SVG `stroke-dashoffset` ring and progress sweeps are sanctioned.** Derive `stroke-dasharray` from `path.getTotalLength()` at runtime; never hardcode the dash length.
- **Transition only what changes.** Always name exact properties. Never `transition: all`.
- **Use `will-change` sparingly**, only for `transform`, `opacity` and `filter`, and only when you observe first-frame stutter.

### Scroll reveals

- **A reveal never gates content visibility.** The pre-reveal state IS the visible state.
- **A scroll reveal fires once per element** and never replays on scroll-back.
- **Whole-section fade-and-rise on scroll is a slop tell, not choreography.** Never add page-load choreography.

## Accessibility

The floor is **WCAG 2.2 Level AA**, and **WCAG is the gate while APCA is the tiebreaker above it**. **Automated testing covers only 30 to 50% of issues:** an axe or Lighthouse pass is an instrument reading, never a conformance verdict. Keyboard and screen-reader checks stay manual.

**The test matrix is keyed `route-or-journey x state x viewport x input-or-AT mode`.** Cover authenticated, empty, populated, loading, success, validation-error, permission-error, dialog, menu, disclosure and toast states where they exist. For axe, select all five tags, because they are incremental: `wcag2a,wcag2aa,wcag21a,wcag21aa,wcag22aa`.

| requirement | WCAG 2 AA | APCA preferred |
|---|---|---|
| Body text | 4.5:1 | Lc 90 |
| Large text (24px, or 18.5px bold) | 3:1 | Lc 60 |
| Non-text UI and graphics | 3:1 | Lc 30 |

### Perception

- **Never encode state or meaning in colour alone.** Every status must also be carried by an icon, a shape, a text label, or a position.
- **Non-text UI elements meet 3:1 against their adjacent surface.** `--track-empty` is derived to clear this floor on its worst permitted surface. `--fg-4` is canvas-only when used as a graphic.
- **Measure the pair that actually renders**, not the page background, and remeasure in both modes. A pair that passes in light can fail in dark.
- **Honour `prefers-reduced-transparency`** (raise surface opacity toward solid) and **`prefers-contrast: more`** (see derivation rule 9). The whole dark ladder is white-alpha translucency, so reduced-transparency is directly load-bearing.
- **Never ship a full-viewport moving background or an abrupt light/dark brightness jump.** Nothing wider than 128px oscillates slowly near 0.2 Hz. Orbit's idle loop is the one slow periodic motion in the product. It stays inside its own box, and nothing else moves with it.
- **Person-typed and Google-provided text gets the full row width first**: habit names, event titles and emails own the headline, with time, source and other metadata beneath. If the headline still does not fit, wrap only between words to at most two lines, then use an ellipsis. An unbroken token (an email, a URL, a code or a word longer than the row) never breaks inside itself: it stays on its line and ends in an ellipsis. Keep the full text one tap away in the row's destination or expanded state and in its accessible name. Habit detail reading headings remain unclamped: words wrap and oversized tokens ellipsize without scrolling, with the full title in the pencil editor input. Running prose, such as a paragraph or a sentence in a message, keeps `overflow-wrap: anywhere` as its last resort. App-authored labels never truncate.

### Keyboard and focus

- **Style controls with `:focus-visible`, never bare `:focus`.** Prefer the browser's own indicator with `outline-offset: 2px`, because it adapts to platform and forced-colours settings. Use a custom 2px ring from the accent token only where the design requires it, and only after inspecting the whole perimeter against every adjacent colour it crosses. Selection controls in this list take an inset 2px `--fg-1` ring in every selection state, and `tokens.fg1` on Android. The list is the segment, radio row, scale option, time option, period chip, weekday toggle, month day toggle, emoji option and date field day. The ring never repeats their accent selection ring, so each group keeps one focus look. A selected control keeps its selection ring under focus: the ring moves directly inside the focus ring, so a focused option never shows its selection by colour alone. **No surface may contain a keyboard trap.**
- **A non-control focus target draws no focus indicator.** A heading or container focused for wayfinding keeps programmatic focus and announcements without an outline or shadow ring. Every focusable control keeps exactly one indicator following its shape, with clearance from its content, including controls with `tabindex="-1"`.
- **Never remove a control's focus outline** without shipping a visible replacement in the same rule. In `forced-colors: active`, keep the default adjustment or use a system colour; never freeze the authored colour.
- **Use `:focus-within`** when a wrapper should light up while an inner input has focus.
- **Web `Input` autofill uses the typed field fill.** Paint `--bg-field` over an opaque surface base through stacked inset shadows on the control: `--bg` on the canvas, `--bg-card` over `--bg` on a card, and `--bg-sheet` inside a sheet. A card inside a sheet uses `--bg-card` over `--bg-sheet`. The existing overlay owns the single visible perimeter at rest, on focus and on error. Check both ring edges against their adjacent colours in both modes. Keep native system colours in forced-colours mode.
- **Every pointer interaction needs a keyboard path**, following the ARIA APG patterns: Escape closes overlays, arrow keys move within composite widgets, Tab moves between widgets, Enter and Space activate. Only `tabindex="0"` and `tabindex="-1"`, never a positive value. Composite widgets use roving tabindex.
- **Provide a "Skip to main content" link as the first focusable element on the web shell**, and give in-page anchor targets `scroll-margin-top`. Web only.
- **The WCAG 2.5.8 AA baseline is a 24x24 CSS-pixel target. Orbit's product floor is higher: **48 minimum, 56 comfortable**, from shared `TOUCH_TARGET_MIN` and `--touch-min`. Month-grid cells are the exception: they fill the column width and stay at least 44px high, because seven 48px columns do not fit at 320px.** Reach it by expanding with an absolutely-positioned pseudo-element on the wrapping label or button, never on the input itself, and never by growing the visible box. Keep visible control geometry unchanged. Give clipping or native hit-testing parents room for the extension and keep neighboring targets distinct.
- **Seven-day row exception:** like the seven-column month grid (`MONTH_GRID_TARGET_MIN`), weekday options divide the available row width equally without wrapping, with distinct targets at least 24px wide and 48px high. Centre each visible chip within its target, cap it at its drawn size, and let the row grow vertically for accessibility text.
- **Never let two hit areas overlap.** Shrink the expansion until they do not.
- **A decorative layer gets `pointer-events: none` and `aria-hidden="true"`**, so it never swallows clicks meant for the control beneath. A scrim that dismisses on click is a control and keeps its pointer events.
- **Add `touch-action: manipulation`** to interactive elements to remove the double-tap delay, and `touch-action: none` scoped to a surface implementing its own gestures. Set `-webkit-tap-highlight-color` to match the design.
- **Never make functionality reachable only through hover.**

### Semantics

- **Reach for semantic HTML before ARIA.** `<a href>` navigates, `<button>` acts, `<div onClick>` is never either. No ARIA is better than bad ARIA. Web only.
- **Every interactive element has an accessible name.** Precedence: `aria-labelledby`, then `aria-label`, then the native label, then `title`. Prefer visible text.
- **The visible label must appear inside the accessible name** (WCAG 2.5.3), or voice-control users cannot activate what they can read.
- **Mark a purely decorative icon `aria-hidden="true"` and `focusable="false"`**, and never put `aria-hidden` on or above a focusable element. A meaningful standalone SVG takes `role="img"` plus a label.
- **Hide a habit emoji beside its own habit name from assistive technology on web and mobile.** If the emoji adds meaning the adjacent text does not repeat, give it an accessible name.
- **Expandable controls carry `aria-expanded` and `aria-controls`.**
- **Alt text by purpose:** decorative takes `alt=""` (present, never missing), informative describes the meaning, functional describes the action.
- **Expose one visible `main` landmark**, label repeated landmarks, and keep headings forming a coherent outline.
- **When text is split into per-word spans for animation**, set the sentence as `aria-label` on the parent and `aria-hidden="true"` on every fragment, and never split a link or a button.

### Forms

- **A placeholder is never a field's only label.** Every input carries a visible, persistent label; the placeholder carries the format example. Label and control share one hit target. The drawings sanction three fields without a visible label: the composer, search fields and inline add rows. Each carries a placeholder that says what to do and an accessible name with the same words. Disabled composer states carry their reason above the pill and omit a state placeholder when it does not fit the text slot.
- **Style a native input's placeholder with `::placeholder`.** Never simulate one with a positioned span.
- **A field's error is linked with `aria-describedby`, the field carries `aria-invalid`, and required state is announced.** Errors render inline beside the field with an icon or text, never a red border alone. On submit, focus the first invalid field.
- **Accept free text and validate after.** Never block typing or filter characters as the user types. Trim before validating.
- **Never block paste** in an `input` or `textarea`. The 6-box OTP primitive is the canonical exposure.
- **Add `autocomplete` with a meaningful `name`**, plus the correct `type` and `inputmode`. `one-time-code` for OTP, `current-password` and `new-password` for auth. Disable `spellcheck` on emails, codes and usernames.
- **Never lose typed input to a re-render**, and warn on unsaved changes before navigation.
- **Keep input text at 16px minimum on mobile web viewports** so iOS Safari does not zoom on focus, via `text-base sm:text-sm`. Web only.
- **Never disable zoom**, and keep every web surface usable at 200% zoom and reflowing at 320px width with vertical scrolling only. Genuinely two-dimensional content scrolls inside its own container. Web only.

### Announcements

Work down this list and stop at the first match: focus already moves there, so nothing is needed; tied to a control, so use `aria-describedby`; non-urgent and untied, so use a polite `role="status"`; urgent and untied, so use `role="alert"`.

- **Render the live region empty and stable before updating its text.** A region inserted together with its content is announced inconsistently.
- **Default to polite.** Overusing `assertive` interrupts whatever the reader was on.
- **Toasts carry brief confirmation and undo only.** Actionable errors and sync failures stay in a persistent surface. Never move focus to a toast. Action toasts dismiss after the standard duration, through a close control or an Android swipe, and on destination change. Timed feedback uses a 5 second floor and pauses on hover or focus. The daily streak moment has its own 2500ms dwell.
- **Anything moving, blinking or updating automatically for more than 5 seconds needs a pause control the person can reach.** Orbit's idle loop and the small face read motion use the `Orbit em movimento` / `Animate Orbit` switch in Preferências and the system reduced-motion setting. No other loop may use that route.
- **Under reduced motion**, replace slides, scales and parallax with opacity cross-fades, kill autoplay, and start carousels paused. Keep the still skeleton tone, progress, instant state changes and brief press feedback. Wrap motion in `@media (prefers-reduced-motion: no-preference)` so it is opt-in; where a global kill switch is the only option, use `0.01ms` rather than `none` so `transitionend` still fires.
- **The `.sr-only` pattern uses 1px boxes, not zero**, with `clip-path: inset(50%)` and `white-space: nowrap`. Never `display: none`.
- **If audio feedback is ever added:** sound never replaces visual feedback, ships behind an explicit off toggle, defaults subtle, and is suppressed under `prefers-reduced-motion`.

## Special surfaces

**Desktop updates.** When a shell update has downloaded, macOS and Windows ask once per version
in a native dialog with Restart now and Later while the main window is visible; a hidden window
gets the dialog at its next show. Restart now waits until typing, Orbit replies, edits and
mutations settle and keeps the Orbit checkpoint, then restarts. Later or dismissal keeps the
verified package and installs it natively on Quit with no web hand-off or relaunch. Only a running
installation delays exit; repeated Quit waits for it, and an installation failure still exits.
A failed installation keeps the package and shows Retry in the shell notice slot and the app menu. Native App or File and tray
restart actions use the same settle and checkpoint owner. An earlier shell without the dialog
keeps the neutral update banner in the shell notice slot. This is the desktop runtime adapter;
browser and mobile update paths keep their existing platform actions.

**Email sign-in links.** The login code step captures the incoming address and code together,
removes the secret from navigable history and completes through the same guarded owner as manual
entry. Waiting for connectivity or fresh bot protection retains the existing code step. Verification
uses its existing busy presentation. Refusal preserves manual editing, explicit Verify and permitted
resend, without an automatic replacement email or retry loop. A changed address, link or session
invalidates pending work. Existing accounts and explicit reactivation keep their session owners.
Android uses the installed email-OTP hint, iOS its one-time-code content type and web one-time-code
autocomplete, with one accessible editable field. Provider suggestions remain opportunistic.

**Paywall.** At most 3 plans. Mark exactly one recommended and style it with the composed TierCard selected treatment. Write bullets as outcomes, not feature names, 3 to 6 visible per plan. Keep the CTA verb identical across every tier. Pair the monthly/annual toggle with an explicit savings callout: the arithmetic is visible, never implied.

**Landing hero (`orbit-landing-page`).** A 3-second message gate: the headline and CTA are readable within 3 seconds, with no visual treatment between the visitor and the offer. If a treatment competes, reduce the treatment, not the copy.

**Landing structure (`orbit-landing-page`).** The page follows the long-scroll reference `lp.pierre.finance/lp/converse` in Orbit's design, with the Orbit AI as the focus, never a description beside a phone mockup. Below the headline and the buttons, the hero shows three phones side by side, centred. The centre phone stands upright and in front. The left and right phones sit behind it and tilt away from it. Each phone shows a different real Orbit surface at the app's logical size, drawn in HTML from the landing components. Hoje is on the left, an Orbit conversation that answers with a data block is in the centre, and Calendário is on the right. The phone screens use the tokens of the `Light mode` section, byte-exact, and the page around them stays dark. The phone screens are the one place where the landing shows light tokens. Each phone frame is a generic device: a plain rounded body with no sensor cutout, no notch, no island and no side buttons. Apple's marketing guidelines forbid iPhone-specific details on a generic device. The phones do not float, do not tilt toward the pointer and never scroll on their own. They arrive with the hero on the scroll timeline, like every other section. Nothing on the page, the hero included, changes without a visitor action. The hero has no floating side cards and no phone carousel. The interactive Orbit demo (ask, propose, approve, edit, reject) is the first row of the features section.

**Landing reference galleries.** `saaspo.com` and `saasframe.io` are recorded references for **landing and marketing surfaces only**, and for the shape of a spec rather than its content. **Never cite either for a product surface.** Marketing calm is not product density.

## External component sources

`beautifului.dev` (MIT) is an accepted source of AI-native primitives, and its record table, tool chips, streaming text and insight cards are the intended inputs to the Orbit surfaces. **A component may be adopted as-is only while it passes this document and the repo gates.** As-is ends the moment a token, a glow, a gradient, a glass material, or an off-scale radius violates the canon: at that point it is a starting point to be re-tokenised, not a drop-in.

The same test governs any future external component, from any source. Nothing enters the codebase because it looked right on someone else's canvas.

## Bans

- **The internal AI risk class never renders to the person.** Every AI write shows a preview that the person approves first. Risk stays an internal input to irreversible marks and destructive confirmation.
- **No decorative glow.** Not on the CTA, not on the FAB, not anywhere. A softened glow is still a glow.
- **No gradient wash.** No gradient borders, no gradient text, no mesh, no bloom, no scanlines, no film grain, no "subtle texture".
- **No Liquid Glass.** No glass material, no frosted chrome as a look, no translucent panel stacked on a translucent panel.
- **No sparkle icon** as an AI or default marker. The AI is Orbit, and its marker is the mascot.
- **No interactive element without a hover state**, and no hover state that uses `transform` or that declares its transition inside `:hover`.
- **No pill used as a CTA outside `PillButton`**, and no pill in a hero. The pill radius means interactive; a static element uses radius 8.
- **No default component-library theme and no default white accent** on any surface, marketing included.
- **No decorative background orbit arcs.**
- No accent outside the rationed list.
- **No habit colour palette and no colour-as-data.** A habit does not carry a colour field in the interface.
- No coloured side-stripe border.
- No raw `--slate-*` references. Semantic tokens only.
- No hardcoded accent `rgba`. Tints come from `--primary-rgb` / `tintFromPrimary`.
- No `oklch()` literal in a shared token or a mobile style.
- No off-scale shadow, and never a hand-rolled `box-shadow` heavier than the token.
- No opaque card-on-card on dark. No borders-as-borders where the kit uses inset rings. No stacked hairlines.
- No off-scale spacing value outside the chosen set and the three named exemptions. No `space-x-*` / `space-y-*`. No margins for sibling spacing.
- No `transition-all`. Animate `transform` and `opacity` only, named explicitly.
- No bounce or elastic easing. No spring overshoot.
- No `h-screen`. Use `min-h-dvh`.
- No structural hacks.
- No arbitrary z-index. Overlays stack on the semantic scale.
- No off-grid icon size. The set is 16 / 20 / 24.
- **No new font families, radii, or colours outside this spec.** Geist Sans, Space Grotesk and Geist Mono. There is no fourth family and no serif.
- No per-component theme branches. The two modes resolve through tokens only.
- No em dashes and no en dashes. No UPPERCASE typed into a string.
- No `<br>` to hand-break copy.
- No text button where a universal glyph exists; no icon-only control without an accessible label.
- No full-bleed pill CTAs outside the **Buttons** allowlist.
- No ad-hoc raw pill button, no hand-tuned button height or padding.
- No fabricated numbers in a shipped UI.
- No numeric design score.
- **No spinner.** No `ActivityIndicator`, no rotating icon, no `animate-spin` and no spinner keyframes. Content that loads shows a skeleton shaped like its final layout; a control that waits shows its skeleton face, and a control whose small Orbit starts an Orbit read shows the small face read motion instead, which is Orbit's motion and not a spinner. The pending reply keeps its three dots. `local/no-spinner` enforces it on web and Android.

- **A set of options never wraps onto a second line.** If measured whole words cannot fit in one segmented row, move the selector into the existing Menu, preserving its selected view.
- **No app-authored label, title, caption, chip, tab, segment or button text that wraps or ends in an ellipsis**, in either locale, at 320, 360, 384 or 412, at the default text size; at large accessibility text a label may wrap but never ellipsizes or clips. Person-typed and Google-provided text follows the full-width, two-line rule in Type roles. A step question in a one-question flow is a sentence. It may wrap to two balanced lines at the default text size. It never takes three lines at 320 in either locale, and it never ends in an ellipsis.
- **No hover, press or focus fill that touches its content.**
- **No screen-level setting, sync status or legend inline on a destination root in the compact shell.** It lives in a sheet or menu with one visible entry. The one primary view switch of a view is exempt. The Calendário day list recurring switch is also exempt by owner order (#1858).
- **No two floating controls in one screen position, no floating control that covers content at the end of a scroll, and no back-to-top control outside Hoje.**
- **No inline link inside a sentence as a row's only action.** The row is the action.
- **No rendered text below 12.**

## Working model

1. **Context** - state the screen's job in one sentence.
2. **Anchor** - already chosen: **spacious, near-black, one rationed accent, warmth in the mark**. Do not re-pick the anchor. The accent HUE is the one open question and is settled at grant 1.
3. **Focal element** - name the one element that wins this view, and how. Demote everything else deliberately.
4. **Differentiator** - name the one memorable move for this screen. It must come from the identity carriers, never from added decoration.
5. **System** - use the tokens above. No new colours, families, radii, or spacing values.
6. **Implementation** - outline structure, then build. Then run the three tests below.

**When reviewing, slow the interface down.** Replay motion at 10% speed and walk every state: hover, focus, active, loading, empty. What feels off at 10% is what is subtly wrong at full speed.

### AI-slop test

Before shipping, scan for the tells and delete what you find:

- decoration used as hierarchy: any glow, gradient wash, gradient border, gradient text, mesh, texture, bloom, or "quiet" background effect;
- **a glass or Liquid Glass material, or a frosted panel used as a look;**
- **a sparkle icon used as an AI or default marker;**
- **a pill used as a CTA outside `PillButton`, or any pill in a hero;**
- **a default component-library theme, or a default white accent on a marketing surface;**
- cards in cards, and cards used where spacing would have grouped;
- a coloured side-stripe border on a row or callout;
- connector or tree lines in a hierarchy;
- grey text on coloured backgrounds; rounded-square icon tiles above headings;
- an oversized centred H1 outside a hero context (the step question of a one-question flow is a hero context);
- the hero-metric template used as decoration, or any invented precise-looking number;
- a whole-section fade-and-rise scroll reveal, or any page-load choreography;
- an animation whose purpose you cannot name from the closed list;
- a heading and the intro beneath it saying the same thing;
- **a descriptive subtitle beneath a heading, label, card, or settings row that restates it;**
- an eyebrow that enumerates rather than labels.

### Squint test

Blur the surface. Hierarchy and section boundaries must still read, and nothing may jump out harshly. This catches the failure the slop test does not: flatness, and harsh lines.

### Scene-sentence test

Describe the rendered screen in one sentence as if narrating a film scene. If it reads like every other SaaS app, the design is generic. It must name Orbit's character: a near-black canvas with real air around everything, quiet tonal panels, one rationed accent reserved for what is next and never for what is finished, and the orbital ring language carrying the identity. If the only way to make the sentence specific is by describing decoration, the design has failed.

## Enforcement

**Prose is not enforcement.** The rules above split three ways.

The accent bytes and spacing scale are settled. The gate status table below records their enforcement.

**For `local/*`, a rule ships at `error` over the changed files; no PR raises a count.** There is no suppression baseline and no `warn` tier.

### Gate-backed

| rule (section) | mechanism | status |
|---|---|---|
| The accent split and its three floors (Tokens) | accent-AA token test: white on `--primary` >= 4.5; `--primary` on canvas >= 3.0; `--primary-soft` on canvas >= 4.5; **and `--status-done` is not `--primary`** | **re-baseline now: grant 1 landed** |
| Byte-exact token acceptance | shared unit test on `createTokensV2` plus the resolved web CSS | re-baseline to the two variants |
| No decorative glow (Bans) | `local/no-decorative-glow` | **flip to `error`**, unblocked |
| No gradient wash / gradient text (Bans) | `local/no-raw-gradient` + `local/no-gradient-text` | **flip to `error`** |
| No coloured side-stripe (Bans) | `local/no-side-stripe-border` | keep |
| No bounce or elastic easing (Motion) | `local/no-overshoot-easing` | keep |
| No `space-x-*` / `space-y-*` (Spacing) | `local/no-space-x-y` | **wire on mobile** |
| Off-scale spacing (Spacing) | `local/spacing-scale` | **re-enumerate to the chosen scale**, unblocked |
| No arbitrary z-index (Stacking) | `local/no-arbitrary-zindex` | keep. `app-overlay.tsx:235` was the standing violation, removed with that component in R1 |
| Focus outline never removed bare (A11y) | `local/require-focus-replacement` | **wire on mobile** |
| Never disable zoom (A11y) | `local/no-user-scalable-no` | keep, web only |
| `<div onClick>`, positive `tabIndex` (A11y) | `jsx-a11y` rules at `error` | keep |
| Image alt text (A11y) | `jsx-a11y/alt-text` + `local/no-placeholder-alt` | keep |
| Dialog / Overlay accessible name (A11y) | `local/require-dialog-title` | keep |
| No `will-change` in a static class (Motion) | `local/will-change-discipline` | **wire on mobile** |
| Raw font feature / axis tags (Type) | `local/no-raw-font-feature-tag` | keep |
| No `calc()` percentage widths (Layout) | `local/no-calc-percentage-width` | keep, web only |
| AnimatePresence `exit` + stable keys (Motion) | `local/animate-presence-exit`, `local/animate-presence-stable-key` | keep |
| No em dash or en dash | `tools/check-dashes.mjs` | shipping |
| Banned-word set (Voice) | `tools/check-copy.mjs --check` | **extend to the 25 enumerated entries, with the scope column** |
| No UPPERCASE typed into a string | `tools/check-copy.mjs --check` | shipping |
| No full-bleed pill CTA (Buttons) | `local/no-fullbleed-button` | shipping, web only |
| Universal actions use icons (Buttons) | `local/no-text-icon-action` | shipping, both apps |
| Control labels stay within 1 to 2 words (Buttons, Copy) | `local/max-button-words` | shipping, both apps |
| Icons only through the barrel | `no-restricted-imports` | shipping |
| No gorhom sheet (Overlay) | `local/no-gorhom-sheet` | keep |
| No `oklch()` in a shared token or mobile style (Tokens) | **new rule** | unblocked |
| No sparkle icon as an AI marker (Bans) | **new rule** | unblocked |
| Off-grid icon size (Icons) | `local/icon-size-grid` | shipping, both apps |
| Pill radius on a static element (Shape) | `local/no-pill-radius-on-static` | shipping, both apps |

### Reviewer-judgment (the `design-reviewer` agent enforces these per diff)

Everything else, and specifically: the 65ch measure, the 2x gap rhythm, concentric radii, optical alignment, "a card is not a layout primitive", one focal element per view, the 4-option ceiling, blur restraint, the frequency gate and the closed purpose list, the motion remediation order, the delight budget, the loading/empty/error triad, the full nine-state set, the listing thresholds, the overlay sizing and scroll-ownership rules, copy naming, "say it once", the supporting-copy ban, error content and placement, confirmation-dialog warrant, eyebrow rationing, the habit-list treatment, the paywall shape, flow-shape parity, colour-as-only-signal, the 3:1 non-text floor, focus management in overlays, reduced-transparency and reduced-contrast handling, and all three shipping tests.

### Not enforceable here

`prefers-reduced-transparency` / `prefers-contrast` handling, the 200% zoom layout, the 320px reflow, keyboard traps, and screen-reader semantics need the **live rendered DOM**. They belong to the proposed a11y baseline-diff CI gate, keyed on the matrix above.

### Repeat reminder surfaces

The habit reminder sheet offers Repeat every for every task and habit schedule (#1922). It replaces relative and fixed-clock reminders. Existing Select, TimeField and ListRow
controls own interval, start time and optional active hours, including an overnight window. All day
is the default. Cadence changes retain the repeat choice in that draft. The timing sheet closes with Done;
Create or Save on the form owns persistence. No repeat-specific token is introduced.

Hoje rows keep the complete next-time phrase as a single metadata token in the canonical wrapping
flow. Its existing measured footer takes over when the heading column cannot fit it. Detail repeats
the API-supplied next instant and offers Done at correction through the existing sheet controls,
including the original reminder instant through the clock icon button named Use reminder time. The correction sheet
uses a trailing small ghost Cancel pill before the filled Save action. Both respect the person's clock
preference and account zone. An absent or null next instant adds no estimated time. Corrections refresh authoritative reads.

Android Done runs without opening an activity. Failure replaces that reminder with one actionless
recovery notification whose body opens the habit. Web opens detail directly after failed Done.
The existing notification preference controls delivery. See `design/habit-form-surfaces.md` for owners.
