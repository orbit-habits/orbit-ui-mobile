# The canvas documents

> **At a glance** - the granted canvas export and design tokens for every redesign surface.
> Build from the active drawings and their amendments below.

### Settled preview row amendment (#2048, #2789)

Under D42, the owner's #2048 and #2789 orders amend the `preview refresh` note in
`Orbit Astra Conversation.dc.html`. On an acting, completed or failed row of a write
preview, the words, any Open action and the outcome stay centred on one line when they
fit. When they do not fit, the words take the full row width and the trailing group wraps
to its own line at the trailing edge inside the row. The write previews are the
pending operation card and the breakdown suggestion. Pending rows keep their actions
beside the title's first line. Read blocks, the day summary and action chips keep their
row layout while they refresh or log. The paired owners and verification live in
[the preview inventory](../astra-preview-surfaces.md).

### Hoje stacked Orbit entry

The owner's #2005 order replaces the Hoje composer with a conversation entry.
The owner's #2042 correction limits that button to the compact shell: Android at every width and
web below 1024. Wide web shows no conversation entry and keeps the sidebar Orbit row. The owner's
#2077 order replaces the drag clause of #2005 and #2042: "the floating astra button is still
buggy. being totally honest, i dont want it floating anymore. fuck it just put it on top of the +
icon to create habit, and we're good". The button is fixed in the create FAB's trailing column,
directly above the create FAB and centred on it, with `ASTRA_BUTTON_GAP` between the two circles.
It has no drag, no move action and no stored position. When the create FAB is hidden, the button
takes the create FAB's position. The create FAB draws on the first frame, before Hoje has
loaded, and leaves only when Hoje settles empty or with a load error, or while a surface is
open. The button uses the lifted-surface treatment, not the canvas ring. `DESIGN.md` Information
architecture item 1 (the front door) and `### The shell` specify the geometry and the end
clearance. Habit detail and the conversation keep the shared composer. This amendment supersedes
the Hoje dock in the drawing and every drawing note that places a floating or draggable Orbit
button.

### Composer collapse removal amendment (#2108)

Under D42, the owner's #2108 order removes the composer collapse from the shared composer on
web and mobile. The composer in the conversation and in habit detail has no collapse control,
no compact mark row and no stored collapse preference, and the prompt suggestions row spans
the full composer content width. This amendment supersedes the note in
`Orbit Astra Conversation.dc.html` and `Orbit Habit Detail.dc.html` that lets habit detail
collapse to one compact mark row (#1668).

## Empty-state composition amendment (#1896)

The shared EmptyState uses the existing 48px asset size for both identity carriers on every
consumer. Orbit's empty thread centres its mark, title, browse action and disclosure as one
24px stack inside symmetric padding, above the live chips and composer. The disclosure belongs
inside that composition. Hoje's completed-day title and hint keep their 8px pairing, with 24px
between that text block and See tomorrow. The paired owners and verification live in
[the empty-state inventory](../empty-state-surfaces.md).

### One Orbit drawing amendment (#2008)

Under D42, the owner's order amends the granted drawings: "que cacete de logo é essa, coloca a do orbit".
Every `OrbitMark` uses the normal drawing with a shared viewBox fitted to its drawn bounds.
Hoje's completed-day state centres the still 48px monochrome `--fg-1` logo itself, without
an extra ring. Title and hint keep their 8px pairing; mark, text and action keep 24px gaps.
Streak notices use the same still logo at their existing 44px footprint, without a second ring.
The onboarding reminder header retains 16px and every other consumer retains its size.
The normal logo replaces every separate small in-app Orbit drawing on web and Android.

### Navigation and overlay motion amendment (#1829)

The owner requests transitions across the app, including spring settlement for sheets.
In `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/tokens/shape.css`,
the comment `Animate transform and opacity only. No bounce, no spring.` becomes
`Animate transform and opacity only. No bounce or spring overshoot.`
This permits the shared damped springs in `DESIGN.md` Motion while retaining the bans
on bounce and overshoot. Token values and the remaining export stay unchanged.

### One Orbit drawing amendment (#1797)

Under D42, the owner's order amends every small Orbit variant in the granted drawings:
"i dont understand this mini astra logo that is not even centralized vertically, on the top left and on the prompt suggestions, change to the normal logo and centralize it".
Every `OrbitMascot` uses the normal drawing at every size on web and Android. Its shared viewBox
fits the drawn bounds, and the drawn centre aligns with its row, chip, button or header centre.
Conversation headers, suggestion and follow-up chips, the Hoje stacked conversation entry and Orbit lines,
idea cards, proactive actions and form fill controls retain their existing size and colour tokens.
The normal mark remains legible at 16px without a second drawing or local positioning offsets.
This amendment supersedes any native 16px Orbit drawing in the export.

### Form presentation and Orbit affordance amendment (#1607)

Type stays first. Short RadioRow content centres within the existing 52px minimum; wrapped
labels grow with first-line glyph alignment. The growing name starts at the standard 54px field
minimum, with identical mirror/input metrics. One Description field follows immediately, before
emoji, understanding, proposals and More details, retaining its full value and validation owner.
Description shares the name field's leading edge; disclosure labels retain their own inset.
When / Quando retains its question and manual picker, with In your own words / Escreva do seu jeito
as the phrase placeholder. The picker owns its selected value without a second ordinary readback.

Under #1700, standalone request actions retain their short visible label beside the canonical
small static face. Menu items use their sibling row geometry and interaction treatment. Actions drop
appended branding, never their label. The owner's authority is: "Revert this, just keep the changes
that remove the bloat, be smart." Inline emoji, date, tag and frequency fill controls remain
icon-only under #1701. Composer entries and send keep their drawn icon controls; suggestion chips
and the composer prompt retain their current short text. Named navigation rows retain visible `Orbit` wording beside
their glyph, matching sibling destinations. The wide sidebar and onboarding shell use this
row; Perfil keeps its named settings row and neutral icon. Follow-up and proactive targets
retain their specific text. Complete ideas send; slotted ideas only prepare a draft. Composer entry
and send remain distinct, with input width and wrapping preserving every action at enlarged text.
The composer reserves its text-action target when allowance disables that action, including when
paste and clear move into the attachment menu. Near-limit and exhausted states keep the same
frame and input position before and after text measurement; the real status slot retains its
96px minimum and grows with its content. Unavailable actions add no hidden focus target.
Both platforms give the persistent input label, which matches the idle prompt, an intrinsic sizing
owner with the input's font and inline padding before wrapping named controls. Web carries this
owner in server markup and its first client layout. Controls bottom-align on their actual visual
line; the last line keeps the field's 4px bottom inset. Menu fit measures the physical reserved
action slot once in every state, including after font and width changes. Disabled state prompts
retain their separate fit check.
When the entry shares the input's visual line, the text start keeps the 4px pill inset plus the
measured entry width plus 8px input padding, in both empty and populated fields. Without an entry
on that line, the text start is 12px from the pill edge.
Live chip action text and Orbit attribution share one wrapping text flow beside the canonical
mark, retaining the complete default action line and first-line alignment at enlarged text.
The send progress slot stays reserved; its skeleton face (`SkeletonFace`) shows only while sending.
Pill actions retaining the small static face reserve a trailing status slot. The skeleton face mounts only
while busy; an idle action carries no looping status animation, including while focused.
Loading, offline, limit, proposal, validation and manual recovery states retain their guards.
This amendment supersedes the glyph-removal inventory below only for invocation/entry controls;
static headings, attribution, plan facts and deterministic acceptance keep their current treatment.
Paired callback dispositions and verification boundaries are in `design/habit-form-surfaces.md`.

### Habit detail read and draft amendment

`Orbit Habit Detail.dc.html` replaces inline rename/settings with one type-aware pencil opening the
complete editor at compact and wide widths. Its read title and emoji are static. Plain Task/Habit
type, readable source description and one immediate completion checklist precede secondary facts.
Readable checklist labels have no disclosure arrow. Uncheck all remains immediate; structural clear,
text, duplicate, remove and reorder are staged in the editor. Save and Cancel own that habit draft.
Shared-object management remains independently committed. Pending, rejected, uncertain and native
queued outcomes follow `DESIGN.md` and the paired habit-form surface inventory. The drawing's editor
transition reuses its existing field composition; production uses `EditHabitModal` and `HabitFormFields`.
Frozen rendering and native device acceptance remain separate from source and unit evidence.

The detail description stays fully visible and selectable with exact source line breaks. Only
validated absolute HTTP/HTTPS spans become independently reachable underlined links; long URLs
remain readable at enlarged text. Web opens a new tab with `noopener noreferrer`; native opening
failure retains the source and offers Retry. Copy description copies the original source, shows
one Check on success and announces it once through visually hidden localized feedback. Copy errors
and manual-selection guidance remain visible. Account or description replacement clears feedback.
This amendment does not make row previews interactive or add a Markdown renderer.


### Full-editor parent relationship

The full editor adds Parent habit / Hábito principal beside tags
and goals inside More details. Its existing ListRow opens the existing radio sheet with exact
No parent (top level) / Sem hábito principal (nível raiz), current selection and full destination
names. Choosing and closing retain a local relationship draft. Only the outer Save persists it;
outer Cancel discards it. No immediate-move verb or second submit action appears in the picker.
Type, title, description, dates and the existing pinned Save/Cancel keep their composition.
`habit-form-surfaces.md` records complete inventory, unknown-parent and queue boundaries.

### Email sign-in entry amendment

`Orbit Entrar` uses the existing verifying presentation for a valid incoming email link.
The captured address and code complete once through the ordinary login owner when connectivity,
fresh bot protection and session ownership permit it. Refused or unavailable attempts retain
manual entry, explicit Verify and permitted resend. Android opts into the installed email-code
hint; iOS keeps its one-time-code hint and web keeps its single one-time-code input.
Hints depend on the configured provider and keyboard; they do not read an inbox or notifications.
Unit guards cover request, session, input and generated manifest boundaries. Received-message,
installed App Link verification, browser fallback and provider suggestions require device evidence.

### Habit form type and date amendment

Create and edit place the two vertical type radios before the focal title. The editable account-date
group precedes More details. Task uses its due date; a dated habit uses its persisted start anchor.
General remains a distinct undated habit with a reachable schedule group. Local date parsing is
free; explicit Orbit dates remain Proposed until accepted or manually selected. Validation preserves
the draft and focuses the required choice or unresolved date. Offline draft editing and manual
picking remain available; each platform retains its existing save connectivity boundary.
The executable Create and Hoje forms put manual cadence inside that disclosure and retain a manual
emoji control for Task and General. Their date candidates use fg-3 inside the neutral dashed
perimeter, with a trailing label-hugging Use date action; acceptance or manual selection restores
normal ink. Detail's read-only DateRow states a date without claiming form dates are immutable.

Habit Detail retains the full quiet type below the full-width title, matching the form choices.
`habit-form-surfaces.md` and `habit-row-surfaces.md` name the paired owners, retained controls and
verification boundaries.

### Habit card indentation and spacing amendment (#1715)

Shared habit rows move the whole bordered card inward by one 16px spacing step per visible
ancestor and shrink its width by the same amount. Inner leading padding stays 8px at every depth.
This supersedes content-only indentation in the Hoje and Habit Detail exports. Hoje, Todos,
Geral and filtered lists use 8px between cards within a family and 12px between families.
Detail children retain 12px separation and depth 1; drill direct children reset to depth 0.
The card owns its fill, outline, focus and controls at its indented edge. The unpainted wrapper
measures the full list width for existing drill limits. `habit-row-surfaces.md` and
`habit-view-surfaces.md` record paired owners and component verification.

### Habit row type vocabulary amendment

Shared rows use the complete nouns `Tarefa` / `Task` or `Hábito` / `Habit` as quiet type metadata
beneath the full-width title. This supersedes the longer task caption in exported rows, including
detail children. Form choices retain `Tarefa única` / `One-time task` and `Hábito` / `Habit`.
Detail headers use the same plain nouns as rows. Row primary and selection accessible names match the short visible caption
exactly once. Type is the first token in one quiet 12px Geist Mono metadata flow below title and
optional description. Existing time, status and child progress precede the actual checklist's
ListChecks glyph and checked/total count. Empty checklists add nothing. Whole tokens wrap without
ellipsis. The glyph uses stroke 1.5, at 16px normally and 24px above 130% text. The same full-width
supporting footer serves enlarged text, the measured inline depth boundary and measured token overflow in a narrow heading column,
with first-title-line controls; ordinary default rows retain whole-row centring. This production
composition amendment adds no unused drawing prop or checklist action.

### Logged parent row amendment (#2114)

Under D42, the owner's order amends the Hoje row drawings: a parent that is logged for the selected
date, while its sub-habits stay open, shows that state. Its check becomes the neutral done disc that
`Orbit Hoje.dc.html` already names; a bad parent keeps its bad check. Its title takes `--fg-3` at
rest and `--fg-2` during row hover or press. Its next due date becomes the last visible metadata
token: "due tomorrow" / "volta amanhã" for the next day, then the existing relative and scheduled
words. The label shows only on today and never for a finished habit. When the full metadata flow
does not fit on one line, the row uses the supporting footer. A row without sub-habits keeps the
#898 treatment. No confirmation, no opacity change and no line through the title.

### Focused read block amendment

`Orbit Astra Conversation` adds `periodTotal`, `periodComparison`, `history`, `read stale` and
`read partial` to its existing state controls at compact and wide widths in both locales.
A total has one supplied figure, its unit and resolved dates. A comparison has both windows,
their supplied values and absolute delta; a zero baseline has no relative percentage.
History uses dated rows, including zero-valued logs, with the existing Show more and Refresh.
The number role, BlockFrame rows, ghost actions, neutral chart and existing tokens are reused.
No new primitive, token, colour, radius, shadow, font, effect or chart type is introduced.

Saved figures and records retain their query scope. Current completion and navigation eligibility
are independent. Signed refresh replaces that query's snapshot; signed paging retains its revision.
One compact state carries stale, partial or failed recovery. Recap detail opens through Show more,
including saved stale recaps. Read-only disclosure and valid navigation share the existing footer
action row with Refresh; signed paging waits for refresh. Write-preview execution stays withheld.
Recap disclosure retains the supplied current and longest streak figures with its narrative and
habit rows. Show less returns to the focused figures. Expanded state and a card-local polite live
region announce disclosure on web and Android, replacing the former page-position announcement.
The paired owners and verification boundaries are in `design/astra-preview-surfaces.md`.

## The authority

**Thomas granted this export on 2026-08-25**, which is what gives it authority. `DESIGN.md` records
the grant in its D42 paragraph, and `CLAUDE.md` points here. Without that grant a canvas export
carries nothing.

**Amendments since the grant, listed so no reader treats the export as byte-identical to it.** An
amendment lands here and in the shipped tokens together, never in one alone, because a canvas token
that disagrees with production is a trap rather than an authority.

| amendment | what changed | why |
|---|---|---|
| #1881, #1905, #1927, #2178 | The sidebar lockup shares its row with the trailing bell, centred vertically; theme starts the control row below at the lockup's leading edge, with the bell and collapse aligned at the trailing edge; the collapsed rail stacks theme, collapse and the bell. Compact web and Android place theme immediately before the bell on all four tabs. The icon shows the target mode; Perfil has no theme selector. | Reuses IconButton, its 44px paint and 48px transparent target, and the existing theme preference path. |
| #1828 | Orbit question blocks reuse the conversation BlockFrame and existing choice, checkbox and Input controls. A five-option radio scale and primitive slider use the existing tokens. Prompts, supplied option labels and end labels wrap in growing rows; required omissions show inline hints and focus the first question. Supplied progress and local answered count remain separate; acting, error, offline, limit, closed and answered states follow the existing answer lifecycle. | The issued question contract needs typed single and multiple choices, scale, slider and yes or no in one answer turn. No drawing covers the two numeric controls. |
| #1613 | Habit Create's When field routes the five recurrence-only weekly equivalents to fixed Week 1 for a deliberate dated Habit, retaining its chosen date and source words. Task retains one inline recovery to the existing Habit choice; blocked Submit focuses that group. Choosing Habit overrides an older General draft using the current Task date; inherited General locks retain parent mismatch guidance and block Submit. Manual corrections and reopened drafts win | Local recurrence is separate from calendar interpretation. It adds no summary, proposal, model call or schedule capability. |
| #1607 | Balanced type choices, compact growing name, description immediately after name, natural-date prompt and canonical Orbit identification on real request/entry targets | Explicit form presentation and action attribution order; request, acceptance, draft and save owners remain unchanged. |
| #1619 focused gamification | One BlockFrame holds the existing Progresso level and XP row when profile is present and the existing achievement cards when the catalogue is present. Empty catalogues keep the existing empty line. Signed refresh and one related Conquistas action remain available | Separate nullable sections answer level-only, achievement-only, streak-only and combined requests. Requested streaks reuse the Progresso figure, DayStrip and read-only FreezeBank anchored to the saved date, with their own heading. No unrequested figures or six-achievement cap. |
| #1619 focused totals and comparisons | A supplied number, unit and resolved window; two comparison windows, their values and supplied delta, without relative percentages for a zero baseline | A read answers its requested metric and dates. |
| #1619 history and recovery | Dated rows retain zero values, signed paging and exact-query refresh; stale and partial reads use one compact state | Snapshot display stays separate from current action eligibility. |
| #1587 | Hoje rows carry actual visible depth with one 16px step per ancestor after the 8px root inset. Well, title and supporting metadata cascade together. Measured content width and scaled title space determine the narrow boundary, accounting for shell scrollbars and safe-area gutters. Boundary rows use the full-width supporting metadata footer with first-title-line controls, and the existing drill; drill resets local depth and detail children use depth 1 once | Expanded grandchildren must remain visibly subordinate to their parents without shrinking controls or flattening adjacent levels. |
| #1588 | Hoje canonical rows restore stored plain text description previews below the title and before metadata, at Geist Sans 14/400 and line height 1.55 with a 4px stack gap. Normal text uses one naturally ellipsized line; above 130% text, up to two lines grow the row. Empty normalized text adds no line. Body feedback replaces the complete radius-20 row fill; sibling actions including selection paint independently and the check centres on the resulting normal row. The painted web row owns reversible 380ms background/outline hover feedback, with a strong hairline and immediate press/reduced-motion feedback | The explicitly requested preview restores stored content through the existing detail path without a new action or request. The active drawing amendment preserves 17/14 titles, the single depth inset and large-text supporting metadata. |
| Orbit blocks in place | `Orbit Astra Conversation` combines the day ring with up to 20 live habit rows and in-place logging; calendar EventRow actions open Calendários with one event selected for import review; streak keeps DayStrip and a read-only FreezeBank linking to Sequência; goals use ProgressBar, tracking badges and named derived sources; metrics keeps BarChart with at most three StatTile figures. The pt-BR stale line reads `A manhã mudou desde que o Orbit montou este bloco.` | Blocks reuse their app actions and live state. This supersedes the drawing's goal rings, metrics note excluding a chart, and masculine reference to Orbit in the stale line. |
| #1471 | `Orbit Progresso` and `Orbit Astra Conversation` use selectable full-height BarChart columns with no slider or horizontal scroll. Each target is its full column, at least the shared 48 touch floor in height, edge to edge with its neighbours. Today opens selected; only the selection uses `--fg-1`, others use `--fg-2`. A short weekday/date and done count follow the selection above the bars, clamped within the chart. Zero and unscheduled days draw a 4px stub; unscheduled days say so. First/last dates and the figure rows remain | Selecting a column ties the readout to its day. This control supersedes the detached slider and the drawing note excluding a chart from Orbit metrics. |
| #1483 | Orbit choice blocks use one column of radio or checkbox options and explicit Send; labels up to 20 characters and descriptions up to 24 each fit one line at default text size. Above font scale 1.3 or web text zoom 130%, rows grow and text may wrap; never ellipsize at 200% text. Pick list habit names use the full available row width, at most two lines then an ellipsis with the complete accessible name and one-tap label expansion independent of its checkbox; detail fits one line at default text size. Review prepares the existing approval preview. | Selected labels use `--fg-1`, resting labels `--fg-2`; one status line follows the trailing action. Selections use `Intl.ListFormat`, and no answer action writes. Identical answer recovery stays available at the limit and refreshes server usage. |
| #1479 | Orbit replies interleave text and block parts in server order, with at most one write preview per reply; unknown block kinds are skipped | Text streams before whole blocks arrive, keeping the first text position, the 16 gap, selectable prose and independent code-block copy controls. |
| Orbit ideas library (#1611) | [Orbit Astra Ideas.md](Orbit%20Astra%20Ideas.md) specifies neutral radius-20 action cards with 16px record insets, inline intent icons and twelve translated prompt examples; live supplied-icon actions are unframed and hidden during search. Complete requests carry plain Orbit attribution; slots only prepare the composer. One column at phone and wide widths retains the AppBar, labelled search, one category strip, eight-idea pages and accessible category names | The bounded composition improves recognition while preserving all 36 prompts, callbacks, draft retention, Calendar Pro + Google gating, load recovery and focus navigation. |
| Habit ranking block | `Orbit Astra Conversation` uses one BlockFrame, resolved date lines, ListRow ranks and names, localized completion counts, Show more and Refresh. Paging appends server rows and keeps query identity; one inline status carries recovery | Reuses the existing frame, rows, formatting, actions and tokens without a chart, totals, introduction or repeated figures. |
| #1366 | Hoje date paging spans the content column: 48px arrow targets at its leading and trailing edges, day title and date centred between equal 12px gaps, in both compact and wide drawings | The placement uses the content-column centre and preserves the shell inset, full date labels and shared touch floor. |
| #1335 | Sobre legal pages keep the short Privacidade/Privacy and Termos/Terms headers; prose titles select the privacy and terms row labels in sentence case | Each prose title names its own document. Web and Android use separate header and document titles matching the Sobre rows. |
| Week time grid | Named timed blocks with status rings, per-day any-time chips and +N, natural short weekdays, one today date disc, one hour scroller and opening near now | The owner's report supersedes #1148 and adopts the Google Calendar week pattern. |
| #1321 | Calendário's any-time gutter uses `Sem horário` in pt-BR and retains `No set time` in en, at 12 with 1.4 line height and 8 padding inside a gutter of at least 96; the label stays whole on one line at default text size and its cell grows when accessibility text wraps | The prior pt-BR label wrapped inside the drawn gutter, contrary to `DESIGN.md` Bans. Agenda values and entry details share the same no-time wording. |
| Orbit full screen | One conversation layout at every width, with NavHeader, a shared thread, one live chip set and a composer with 16 padding; wide web keeps its sidebar with an Orbit row above Hoje and drops the resting Hoje shell composer while retaining the active selection tray in the pinned bottom slot; habit detail keeps its own composer | Orbit opens as a layer with no route or Android tab. Compact shells cover the tab bar; wide web replaces the destination column from every Orbit entry, including proactive and empty-state actions. The empty disclosure uses `--fg-3` and the close control is 48. App implementation follows in #1295. |
| 2026-10-04 | Dark `--primary-text` uses `#ED773E` and dark `--track-empty` uses `#8B8B8E`, with their widget mirrors | Each is the first rounded byte at constant source OKLCH hue and chroma with higher lightness. Accent text clears 4.518:1 on card-child hover; the empty track clears 3.001:1 on the calendar card and hover inside a sheet. The immediately preceding bytes measure 4.497:1 and 2.993:1. |
| Sequência freeze details | The current streak, fourteen-day strip and one Freezes or Congelamentos row form a stable summary at both widths. The row keeps the bank’s count / capacity format as a single-line trailing value in the secondary foreground, including repair states. Loading hides the value while reserving its space and keeps its disabled chevron above the non-text contrast floor. The labelled row opens a sheet holding the longest streak, tier, legend, bank, earning bar, protected dates and all freeze and repair notices. Loading reserves the same summary blocks and disables the entry | Variable lists, full banks and notices cannot move content after the summary. The shared sheet keeps long details scrollable and retains repair confirmation and recovery. |
| Progresso overview | The root contains the 30-day chart, completion rate, active days, best weekday and most consistent habit, then Sequência, Metas and Conquistas sub-menu rows. Sequência owns its freezes and protected days. Metas retains every goal action. Conquistas retains the drawn level and XP row before the achievement categories. Each opens its own route with a visible back control | Supersedes the inline detail stack in `Orbit Progresso.dc.html`; the detail drawings remain the reference. Three entries keep level and achievements together. Navigation stays available during loading, empty, locked and error states on both platforms, in a centred column capped at 740px. |
| Native mobile rule | Habit Detail and Orbit Conversation use the attach menu composer; Hoje uses the conversation entry stacked above the create FAB (#2005, #2042, #2077); Hoje uses a whole-row proactive action, date paging at the content edges and top-centre back-to-top; Calendário moves repeat, Google Calendar and legends to disclosure and restructures day rows and figures; Progresso moves its legend to a sheet and long figures to rows; Perfil uses icon-led sub-menu rows; Avisos uses an options menu and root/sidebar bell examples. Habit Detail puts the emoji well, rename and header ring on a controls row above the full-width wrapping title and summary, with 12px metadata gaps and 24px to the strip. Every Progresso tab glyph is layout-dashboard. `native-mobile.js` renders the amended drawing primitives alongside the mirrored export. Composer, Shell412, TabBar, Menu, StatTile, ListRow, SegmentedControl, NavHeader, Badge and HabitRow contracts carry the matching rules | Product labels remain whole, typed text gets full width then two lines, rows grow at 200% text, and secondary content preserves selection in disclosure. Progresso and Perfil bell-only rows scroll. The touch floor follows the shared touch target amendment. |
| Touch targets | `--touch-min` is 48px on web and 48 logical pixels on Android, from shared `TOUCH_TARGET_MIN`; small pills retain their visible geometry and reserve the expanded hit area; month-grid cells use their full column width and at least 44px | Controls stay usable with distinct, non-overlapping targets at compact widths. |
| Orbit connections | Perfil > Orbit owns Conexões with Google Calendar and feature-gated Notion. The Google Calendar row and the retained Sincronizar calendário row both open the Calendários sheet through `/calendar?import=1`. Notion grants read-only access to chosen pages, with connection, reconnect and confirmed disconnect states | Connection management belongs with Orbit settings. |
| Perfil sub-menus | The account row opens Conta, followed by Preferências, Orbit and Notificações; Mais do Orbit and sign out stay inline | Grouped navigation replaces the five-heading page so a setting is found without scrolling past every group. |
| #1288 | Calendário shares one centred navigation row across all four views; span titles are borderless mono controls that return to today, and Agenda rows carry a time or no-time value, a status ring and entry details | Agenda keeps day order stable, lists no-time habits before timed habits and builds the today heading from one localized template. |
| #1107 | `Orbit Pro`: outcomes move into each tier card, and loaded cards hug their content | The owner's decision puts the four Pro outcomes on each tier and removes the separate outcomes list. Price-loading reservations belong only to the loading state. |
| Hoje one Orbit slot | Web and Android show one slot below the habit-view switch and above the date in Hoje only: unread proactive check-in, otherwise returning guidance, otherwise the daily summary. The summary's first sentence opens its full text as Orbit's newest conversation message, preserving earlier turns. Loading, retry and the free plan's upgrade path use the same slot. One 20px glyph, one padded target at least 48 high and at most two prose lines | Supersedes the separate summary block. Hoje carries no second insight, AI badge, expand action or the conversation entry. Only the way in and this slot carry the glyph outside the conversation. |
| Hoje Orbit entry | One fixed neutral 60px the conversation entry replaces the Hoje composer in the compact shell only: Android at every width and web below 1024. It sits directly above the create FAB, centred on it, `ASTRA_BUTTON_GAP` apart, and takes the create FAB's position when that FAB is hidden. It has no drag, no move action and no stored position, and opens the existing layer. Wide web keeps the sidebar Orbit row. Habit detail keeps its composer | #2005, #2042 and #2077 amend the drawing. Conversation chips, draft, disclosure, queue and running replies retain their existing owners. |
| Onboarding final Pro step | Onboarding ends with the free Pro trial step, or the Orbit Pro paywall for an account not on a trial; paid Pro finishes normally | The owner’s decision replaces D69 item 17 and the Onboarding drawing’s no-plan and no-price rules for that final step only. |
| Light transparent hover | `--p-l-hover` uses `rgba(9,9,11,0.11)`; supporting text under the fill uses `fg-2` | The step measures 1.271:1 over white and 1.276:1 over the canvas. |
| Light empty track | `--p-l-track-empty` uses `#7E7E82`; `--status-empty` retains this neutral at rest and under hover | Constant OKLCH hue and chroma with lower lightness clears 3.036:1 on canvas hover, 3.180:1 on card-child hover and 3.052:1 on canvas selection, while staying between `fg-3` and `fg-4`. |
| Light accent and status text | `--primary-text` uses `#A63A00`, `--status-overdue` and its text role use `#7D5700`, and `--status-bad-text` uses `#C00000`; only `fg-3` promotes to `fg-2` under light hover | Lower source OKLCH lightness with fixed hue and chroma before gamut-clamping and byte-rounding. Worst-stack well-hover ratios are 4.522:1 orange, 4.510:1 amber and 4.502:1 red; canvas-hover ratios are 4.887:1, 4.874:1 and 4.865:1. |
| Opaque control hover | Added `--bg-hover-opaque`: dark reuses `--p-hover`, light uses `--p-l-hover-opaque` at `rgba(9,9,11,0.11)` | Layered over the resting elevated fill, the hover step measures 1.477:1 dark and 1.271:1 light, clearing the 1.25:1 floor. |
| 2026-09-29 | `Orbit Entrar` and `Orbit Verificacao` centre their compact columns with equal vertical padding | The owner's phone layout decision places both sign-in steps between the safe areas. |
| 2026-09-29 | `Orbit Wrapped`: period line and weekday note from `fg-4` to `fg-3` | Both lines are text, and `fg-4` only clears the non-text floor on the canvas. `fg-3` clears the text floor. |
| 2026-09-28 | Calendário uses one centred column at both widths, with the view selector in the header and a 24px day-card inset | The owner's layout decision replaces the split and sheet composition. |
| 2026-09-28 | Removed the naming note from both locales of `Orbit Sobre` | The note describes an internal writing rule rather than information a person needs on Sobre. |
| 2026-09-11 | Added dark `--primary-text` at `#E16D33` and light at `#B64900`, then moved the Android widget streak figure to it | The widget streak is rationed accent text on a raised surface. `--primary` measured 4.057:1 on the dark card and 3.680:1 on its well, below the 4.5 text floor. The raised-surface pair measures 4.510:1 dark and 4.509:1 light on its worst surface. |
| 2026-09-10 | Corrected dark `--track-empty` to `#7A7A7D` and light to `#7F7F83`, then kept `--status-empty` bound to it | The first values measured only canvas and replacement hover. These clear the reachable selection and card-child hover stacks after range endpoints were reduced to one tint, while preserving the neutral ramp. |
| 2026-09-10 | Light `--p-l-overdue` from `#946A00` to `#886100` | The old value missed the 4.5 text floor on the light well, on hover, and on the 10 percent overdue tint the session-expiry warning paints text on. The new value measures 4.91, 4.73 and 4.70 on those, and 4.95 on the widget well, preserving the OKLCH hue and its 36.3 degree separation from the accent. |
| 2026-09-09 | `--p-hover` dark, alpha `.14` to `.13` | `--fg-3` measured 4.39 on the hovered surface, under the 4.5 text floor. `.13` is the only value that also keeps the hover step above the 1.25:1 minimum. Closed limit 2 in the design-system readme. |
| 2026-09-09 | `Orbit Avisos`: unread-row body, timestamp and target from `fg-3`/`fg-4` to `fg-2`, and the target icon to `fg-3` | The unread row is a hover CHILD inside a card, so its hover surface composites to `#313133`. There `fg-3` measures 4.03 and `fg-4` 1.98, under the 4.5 text and 3.0 graphic floors. `fg-2` measures 7.86. Both platforms already shipped `fg-2` text; the drawing had not moved with them. |

### Streak notice amendment surface inventory

| Paired web and Android surface | Contract |
|---|---|
| Daily earned streak | Existing shell notice, 16px inset, 12px gap, 28px tabular previous/final figure and plural day unit. One still monochrome 44px normal OrbitMark, without a surrounding ring (#2008). |
| Milestone streak | Same lifecycle and 44px logo, with the complete final milestone sentence, 24px inset and 16px gap; no invented previous value. |
| Other earned facts | Existing copy, queue priority and manual lifetime, with coherent exit handoff and the same still 44px monochrome Orbit logo. |
| Entry, hold and manual exit | Fully opaque +12px entrance, daily figure in 280ms ease-out, with a still logo; static hold; live-value +12px/fade exit in 220ms ease-in. Retain the actual queue item through completion. |
| Daily automatic exit and pause | Exit at 2280ms, layout retained until 2500ms; late hover or keyboard focus cancels exit and fallback. Resume a fresh 2500ms schedule after every pause ends. Manual exit stays committed. |
| Reduced motion and background | Final static logo and value; immediate reduced-motion dismissal. Live changes preserve a held deadline or complete a pending exit. Background settles movement; resume uses the valid clock deadline without replay. |
| Privacy, announcements and keyboard | Exact ID and account generation guard every callback. Account replacement and invalidation clear immediately. One empty-then-updated polite atomic final announcement; no arrival focus movement, and guarded manual focus recovery. |

The active celebration drawing and DESIGN.md carry this amendment together. Unit guards cover the
actual paired component/store lifecycle and shared deadlines. The layout workflow and orchestrator
own rendered transforms, opacity, bounds, both locales/themes, normal/reduced motion and 200% text.
Real Android rendering, movement feel and TalkBack remain device-verification boundaries.

### BarChart amendment surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Progresso overview | Thirty daily columns remain visible at compact and wide widths. Existing completion figures, best weekday, top habit, navigation and loading, empty, locked and error states stay with their owners. |
| Orbit metrics block | Existing metric series and figure rows use the shared selectable chart. No-data and absent-series behavior, habit context and destination links remain. |
| Orbit period insight | Existing daily and weekly series use the same control on the overview page. Figures, habit rows, narrative pages, paging and destination links remain. |
| Shared chart control | Hover and held press paint only on the bar with the existing selected foreground; one keyboard indicator follows the padded moving readout. Transparent full-height column targets, one selected neutral bar, localized complete radio names, today selection, moving bounded readout, first/last dates and baseline stubs. Web uses one roving tab stop with arrows and Home/End; Android uses radio roles, checked states, presses and accessibility actions. |

Vitest covers chart behavior, column geometry and edge readouts on both platforms. Web cases also
mount the owning Progresso composition at 320, 412 and 1352. The layout workflow owns whole-page evidence;
TalkBack and real Android text rendering remain device-verification boundaries.

### Habit ranking block amendment

The ranking composition in `Orbit Astra Conversation.dc.html` uses the existing BlockFrame and
ListRow structures. The frame has no header count. Its body starts with separate first and last
date lines, both including the year; the last date is the day before the exclusive API boundary.
Each full-width row carries the server rank, emoji and habit name, followed by the completion
count and its localized unit. The whole row opens the actual habit. Personal names keep their
two-line treatment and complete accessible name; count values never ellipsize. No new token,
colour, radius, shadow, font, effect, chart type or primitive is introduced.

Show more appends server pages with stable row identity. Repeated presses cannot duplicate a page.
The action retains focus while loading; its disappearance at completion moves focus to Refresh.
Refresh retains the signed query's absolute window, filters, metric and page size. Partial results
never claim completeness. One short inline status carries partial, stale, offline and failed-action
states, and a removed target offers Refresh. The empty state is one localized line inside the frame.
There is no introduction, explanatory paragraph, total, share or second breakdown.

| Surface and states | Web owner | Android owner | Verification |
|---|---|---|---|
| Negotiated part, validated payload and history | Shared chat schemas and block registry | Shared chat schemas and block registry | Producer-derived contract and registry cases |
| Resolved dates, ranks, names and counts | `chat/habit-ranking-card.tsx` | `chat/habit-ranking-card.tsx` | Both locale catalogs and rendered component cases |
| In-place pages, ties, double presses and final focus | `hooks/use-habit-ranking.ts` | `hooks/use-habit-ranking.ts` | Shared controller and platform action cases |
| Empty, partial, stale, offline, failed refresh and removed targets | Ranking card and action hook | Ranking card and action hook | Boundary and rendered recovery cases |
| Account replacement and late responses | Ranking action hook and session generation | Ranking action hook and session generation | In-flight request cases |
| Narrow and wide layouts, long names, large counts and 200% text | Ranking card with existing ListRow | Ranking card with existing ListRow | Hermetic Chromium covers web; native text and TalkBack still require a device |

Owners are under each app's `components/` directory unless prefixed with `hooks/`. Both appearances
and both languages share these owners. The drawing's ranking, ranking empty and ranking stale
states show this composition. The renderer keeps the answer's query while habit navigation uses
the existing detail destination. It adds no unsupported period parameters to that destination.

### Ordered Orbit reply surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Streaming reply | Withhold provisional prose and retain pending dots or running tool feedback until final delivery. |
| Ordered final reply | Text and blocks retain server order with a 16 gap; every registered kind uses the platform registry. |
| Unsupported or malformed block | The part is skipped while text and valid blocks remain; a fully skipped reply uses its joined text. |
| Legacy and cached reply | Missing or null parts adapt the joined text and cards in their existing order, including every record list. |
| Prose and trailing slots | Validated negotiated answers lead with their block or operation surface. Completed trace disclosure follows the answer. Zero to two short follow-up pills use the existing small Button. Markdown retains code-block copying. |

Chromium unit geometry covers the first text offset and scroll position during final replacement.
Controller tests drive final delivery and conversation resize callbacks on both platforms, retaining
the reading position until the next send or a deliberate return to the bottom.
Native component tests cover ordering and the existing spacing cases. Whole-page layout remains
owned by the layout workflow, and native text geometry remains a device-verification boundary.

### Hoje date pager amendment surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Hoje selected day | Day title and full month date centred between edge targets; compact 320 and 412 geometry and full date labels in both locales. |
| Hoje another day and forward boundary | Same geometry with the centred date label returning to today and an enabled or disabled forward target. The label is inert on today, retains the 48 touch floor and one focus indicator, and announces the return action away from today. No separate Hoje jump control. Native composition tests include the proactive line and populated habit rows. |
| Hoje compact and wide drawing | Both pager compositions span their content column with 48px targets and centred labels; this amendment and DESIGN.md record the placement. |

The date pager has no separate loading, empty or error state. Those belong to the surrounding habit
list and do not change its placement. Large text grows the date row without clipping or overlap.
Vitest owns isolated Chromium and native Yoga evidence; the layout workflow owns whole-page
geometry, and real Android text rendering remains a device-verification boundary.

### Legal title amendment surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Privacy document | Short Privacidade/Privacy header and Política de privacidade/Privacy policy body title, matching the Sobre row in each locale; full document and closing contact remain present. Both platform layout tests mount the owning page. |
| Terms document | Short Termos/Terms header and Termos de uso/Terms of use body title, matching the Sobre row in each locale; full document and closing contact remain present. Both platform layout tests mount the owning page. |
| Sobre drawing | Privacy selects the privacy row and terms selects the terms row for their prose titles, in both locales and at both drawn widths. |

These read-only documents have no data-loading or empty state. Back navigation and the document
scroll owners retain their existing behavior.

### Week time grid surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Semana page and week wrapper | Fill the height below the header with one hour scroll owner; 1352x726, 1100x726 and 412x640 cases at font scale 1; 1352x726 and 1100x726 also at font scale 2. The weekday header and any-time lane pin only while together they occupy at most half the hour viewport; larger panes scroll with the hours. |
| Weekday header | Natural short names, pinned with the lane only while their pane fits within half the hour viewport, one today date disc, day selection and clearance from calendar options. |
| Any-time gutter and per-day lanes | Empty, one, two and three-or-more habits; named 28 chips inside separate 48 targets and +N day disclosure; long words and unbroken tokens. |
| Timed blocks | Two-line names, status ring, bad mark and time; concurrent and adjacent lanes, transparent future blocks and full-name disclosure. |
| Hours and position | Every hour labelled, aligned gutter, horizontal columns, now in today's column and upper third on opening, earlier morning for another week and trailing space at 200% text. |
| Entry and day disclosures | Existing CalendarEntryDetails and day sheets retained; complete titles, selection and scroll preservation, localized copy and loading, empty and error states. |
| Drawing and specification | Amended calendar drawing, views note, TimeGrid contract, scroll ownership and docs registry; crowded Chromium unit geometry and CI page layout cases. |

The unit geometry fixtures include crowded lanes and long titles. Whole-page layout and real native
rendering remain verification boundaries: the layout workflow owns page evidence, and the unit
screen tests verify native scroll ownership without an emulator.

### Return-to-today navigation amendment surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Hoje header and date pager | No header jump pill. The centred date label returns from past and future days, remains inert on today, announces its action in both locales and retains a padded 48 target and one focus indicator. Surrounding loading, empty, error and populated lists share this pager. |
| Calendário month header | The month label returns to today's selected day, including from another day of the current month. The adjacent chevron retains the month and year picker and wraps below the whole label when large text needs another line. Month controls have no gap so full labels and independent 48px targets fit the narrow column; other views keep their 8px gap. |
| Calendário week, range and agenda headers | The centred span label returns to the span containing today and remains inert on the current span. Existing paging boundaries and view selection remain intact. |
| Calendário month and year picker sheet | Month selection and year browsing remain available; the separate current-month shortcut is removed. |
| Other date controls | Form date pickers and habit history controls have no separate return-to-today action and retain their existing jobs. |

Unit tests cover activation, keyboard behavior on web and native target styles. The layout workflow
owns full-page web evidence. Android screen geometry remains a native rendering boundary.

### Habit detail header fill clearance amendment surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Habit detail header column | `Orbit Habit Detail.dc.html` draws 12 from the emoji and actions row to the title and 4 from the title to the frequency summary. The owner's fill clearance order names this surface: the rename fill never touches the emoji row or the summary line. A 4 gap cannot hold a block fill with 4 of clearance, so both gaps are 8. The header keeps its drawn height and the summary keeps its drawn position; only the title moves 4 up. |
| Habit rename fill | The fill reaches 4 above and below the title and 12 to each side, with one inset focus indicator; the 48 target comes from the hit area, not the paint. |

`habit-title-focus.spec.ts` and `habit-detail-spacing.spec.ts` hold the drawn header height and the glyph and summary clearance on web;
the Android interaction fill clearance tests hold the same gaps and the 16 total.

### Any-time label amendment surface inventory

| Paired web and Android surface | Contract and evidence |
|---|---|
| Week time-grid gutter | The shared no-time label fits the 96 minimum gutter in both locales at default text size, including crowded days; accessibility text can wrap and grow the aligned day band. Chromium unit geometry covers 320, 360, 384, 412 and 1352; native unit geometry covers the same widths at font scale 1 and measured growth at font scale 2. The CI label-fit case covers 320, 412 and 1352. |
| Agenda row value | Untimed entries use the amended shared wording in both locales; populated row tests retain complete accessible announcements and ordering. |
| Entry details meta line | The existing shared no-time key supplies the amended wording beside the status on both platforms; existing details tests retain complete titles and disclosure behavior. |
| Calendar drawing | Both locale variants follow the shared gutter wording, padding and line-height contract. |

Loading, empty and error states retain their existing controls; this amendment changes the shared
no-time wording and gutter geometry rather than the calendar's state or disclosure behavior.

## Identity amendment

One amendment covers every active drawing. Each Astra glyph, each hollow Orbit mark, each "Astra" label, the conversation header mark, the participant mark, the empty thread mark and the conversation entry follow `design/spec/identity.md` (`## Identity & anchor (locked)`): Orbit is the app, the AI and the mascot, and there is one mark. A drawing that shows a retired mark or the old second name draws the mascot and the name Orbit when a surface is built.

## The landing page drawing

`Orbit Landing.dc.html` is the granted drawing of the landing page. It is not part of the export. It shows the whole page at 1440 and at 390, in Brazilian Portuguese and in English.
Source of the live code: the repository `orbit-landing-page`.

The four pictures are in `landing/`. Each one shows the still picture of each scene. The pictures at 1440 are stored at 1080 pixels wide to keep the files small.
The rules of the page are in `DESIGN.md` (`### The landing page`). The page also has a button that pauses all the motion, and the pictures do not show it.
When the design of the page changes, replace the four pictures.

## The create flow drawing

`Orbit Criar.dc.html` is the granted drawing for the create flow on a phone. It replaces the retired Habit Create drawing and takes that drawing's surface ids. It draws the one-question flow, the Orbit line, the quick options with one free path, the summary and the result dialog. Where it conflicts with a rule that protects people, `DESIGN.md` wins. Each row below is an amendment to the drawing.

| The drawing draws | The rule that wins |
|---|---|
| Primary action disabled at 0.4 opacity | Submit stays enabled (`design/spec/buttons-overlay.md` Buttons) |
| Progress dots are `aria-hidden` with no text | Progress has the accessible name `Passo {position} de {total}` |
| Summary chips are 44 high | The 48 touch floor |
| The selected option ring is `--fg-1` | Focus owns the `--fg-1` ring. Selected uses the current-position ring in `--primary` |
| Field radius 16, height 56 | `Input`: radius 12, minimum 54 |
| Native `input type="time"` | `TimeField` |
| The sentence is built by concatenation | Full templated strings |
| Static dots at radius 999 | `Pager`; gate `local/no-pill-radius-on-static` |
| The row label "Notas, checklist, tags e meta" | The label rule in `DESIGN.md` Voice: a field asks a question in the person's words |
| The line has `aria-live` and changes while the person types | The announcement rule of the Orbit line in `DESIGN.md` Voice |
| The dialog draws Orbit at 140, radius 24 and a 0.64 scrim | Orbit at 128, radius 20 and `--scrim` |
| The step slide is 320ms | `motionDurations.slow` |

**Precedence is a ladder, defined in `DESIGN.md` D42.** `## Information architecture` outranks every
drawing on whether a surface should exist. `## Bans` outranks every drawing, so a granted export
never authorises a banned value. **Below those two the drawing wins**, over `DESIGN.md` prose, a
ticket body, and this file. `DESIGN.md` remains the written spec and the place mechanical rules are
enforced, but a drawing here outranks a sentence there (D42).

Each `.dc.html` is **one screen as one interactive document**, not a picture of a screen. It carries
a control bar with four axes, mode, width, state and locale, and renders the whole matrix from one
build.

| document | screen |
|---|---|
| `Orbit Hoje.dc.html` | Hoje, the habit list, the core loop |
| `Orbit Calendario.dc.html` | calendário, the month grid, the day cell and the event row |
| `Orbit Progresso.dc.html` | progresso, and the goals that live inside it |
| `Orbit Perfil.dc.html` | perfil and settings |
| `Orbit Criar.dc.html` | criar com o Orbit, the one-question flow on a phone |
| `Orbit Habit Detail.dc.html` | one habit, its history and its actions |
| `Orbit Astra Conversation.dc.html` | the full-screen Orbit conversation and the web sidebar Orbit row |
| `Orbit Astra Ideas.md` | the scoped Ideas action composition and state matrix (#1611) |
| `Orbit Wrapped.dc.html` | Wrapped, its cover and its pager |
| `Orbit Onboarding.dc.html` | onboarding |
| `Orbit Entrar.dc.html` | entrar |
| `Orbit Verificacao.dc.html` | the code entry |
| `Orbit Assinatura.dc.html` | assinatura |
| `Orbit Pro.dc.html` | the Pro surface |
| `Orbit Avisos.dc.html` | avisos, the notification surface |
| `Orbit Busca.dc.html` | busca |
| `Orbit Celebracao.dc.html` | the celebration set |
| `Orbit Estados.dc.html` | the shared state set |
| `Orbit Offline.dc.html` | the offline surface |
| `Orbit Sobre.dc.html` | sobre |
| `Orbit Sobreposicoes.dc.html` | the overlay set |
| `Orbit Widget Android.dc.html` | the Android home screen widget |
| `Orbit Landing.dc.html` | the landing page, `orbit-landing-page` |

### Pro plan-card surfaces

1. `/upgrade` on web and Android: the free and trial pitch, including the last trial day,
   annual or monthly selection, coupon arithmetic and checkout pending or failed.
2. The final onboarding paywall on web and Android: the same annual and monthly cards,
   with price loading, price failure, retry and offline states shared with `/upgrade`.
3. The final onboarding trial step on web and Android: the pitch and the comparison of
   5 messages a day against 100 messages a week,
   with outcomes owned by purchasable tier cards rather than a standalone pitch list.

Both card owners cover loaded prices, loading reservations, absent prices, retry and offline
states in English and Brazilian Portuguese. Card geometry covers compact and desktop widths.

## The design system, under `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/`

`_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/tokens/` holds the **183 authoritative token values**. A number typed into a component that
disagrees with a token here is wrong, whatever any document says.

| file | what it fixes |
|---|---|
| `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/tokens/colors.css` | the surface ladder, the foreground ramp, the one accent and the status set |
| `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/tokens/spacing.css` | exactly ten values: 0 4 8 12 16 24 32 48 64 96. **20, 28, 40 and 56 must not appear** |
| `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/tokens/shape.css` | the radius scale, the shadows and the motion durations. Radius 999 means interactive |
| `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/tokens/typography.css` | three families and a closed size set: 12 14 16 17 20 22 28 34 44 60 |
| `.../tokens/fonts.css`, `.../tokens/base.css` | the font faces, repointed at the tracked binaries in `design/brand/fonts/`, and the reset |
| `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/styles.css` | the shared component styles |
| `_ds/orbit-design-system-918bd5d7-839c-4dd0-811b-4a8781f60507/_ds_manifest.json` | the inventory: 41 component names with their canvas source paths, and 36 guideline cards with a one-line summary each |

**A component in the manifest is a promoted primitive. A component that appears only inside a screen
is drawn inline there**, and the screen is its reference. Both are equally binding.

**A guideline-card subtitle names a component and summarises it in one line. It is an index entry, not
a specification.** The Actions card says only "Button variants and the FAB, dark and light", while the
screens deliver the variants, sizes, states and measurements. The binding specification of any
component is: the token values, `styles.css`, and every screen that draws it, with the screen named in
its ticket as the reference. Read those, not the subtitle.

## What is deliberately not committed

* **The font binaries.** `design/brand/fonts/` already carries them.
* **`support.js`**, the canvas runtime. It is vendor code and its em dashes fail the repository dash
  gate.
* **`_ds_bundle.js`**, which is compiled output carrying no readable component source.
* **`_adherence.oxlintrc.json`**, the canvas's own lint config. Nothing here consumes it, and its
  messages carry em dashes the dash gate rejects.

### Reading them, and rendering them

**Reading works from a checkout.** The markup is plain HTML with a `{{ }}` template layer, each
screen carries a prose report block explaining its own decisions, and every stylesheet link resolves
against the design-system tree committed beside them. That is what an implementer needs and it is why this
export is here.

**Rendering does not work from a checkout, by design.** Each document also pulls `support.js` and
`_ds/<uuid>/_ds_bundle.js`, and neither is committed. To see one rendered, export the project archive
from Claude Design and open it there, or drop those two files beside these. The font binaries are
already tracked: `tokens/fonts.css` resolves into `design/brand/fonts/`, so nothing needs copying.

The `_ds/<uuid>/` directory keeps the export's own UUID name because the screens link through it.
Flattening it silently breaks every stylesheet reference.

### The component contracts

The binding prop contracts live in `packages/shared/src/contracts/`, one folder for each component group. Both
platforms' components consume them. Each group folder holds at least one `*.type-test.ts` file, but not every
contract file has its own type test. This folder holds no copy of them.
Where a screen and a contract disagree, the contract is the stricter artifact and the screen is a prototype: a
`.dc.html` is never type-checked, so several screens omit a word a contract requires. Build to the contract and
supply the word.

The matching `.jsx` implementations and `.prompt.md` files stay in the Claude Design project and are not
mirrored here: the canvas's own React source is not the app's.

`CanvasControls` is deliberately absent. It is the canvas review bar, chrome for the drawing tool
rather than a product surface.

## Calendário Agenda amendment surfaces

1. The shared Mês, Semana, Período and Agenda navigation, including paging, the current-span action, the disabled next range and the month picker, on web and Android.
2. Agenda day headings and populated, loading and empty lists, with clock-formatted values, no-time values, ordered rows and status marks, on both platforms.
3. The Mês selected-day card, with the same day order and complete today-title template, on both platforms.
4. The Agenda entry-details sheet, preserving full habit text, time and status on both platforms.
5. The granted Calendário drawing at both widths, including shared navigation and the Agenda details disclosure.

## Small static face surface inventory

Each row names the paired web and Android component unless a platform is explicit.
The glyph primitives provide the asset; their consumers below own its placement.

| Consumer | Disposition |
|---|---|
| `today/today-astra` | Moved its sole 20px glyph into `today/today-astra-line`, shared by the check-in, returning line and summary states. |
| `today/today-ai-summary` | Removed the heading glyph and both loading and loaded round-button glyphs. Uses the single slot instead. |
| `shell/shell-wide` (web) | Retained the sidebar conversation entry. Android uses its composer entry instead. |
| `shell/composer` | Retained the habit-detail conversation entry. In the compact shell, Hoje uses the conversation entry stacked directly above the create FAB, centred, `ASTRA_BUTTON_GAP` apart, with no drag, no move action and no stored position (#2005, #2042, #2077); wide web retains the sidebar Orbit row. |
| `profile/profile-nav-icon` | Draws `OrbitMascot` as the Orbit settings row's leading icon (#1780). The labelled settings row remains aligned with its neighbours. |
| `onboarding/onboarding-create-habit` | Removed the proposal-heading glyph; the attribution text and proposed treatment remain. |
| `habits/habit-create-frame` | Removed the origin glyph; the conversation-origin text remains. |
| `habits/habit-form-fields/tag-suggestions` | Removed the suggestion-action glyph; its localized label, loading, proposals, acceptance and retry remain. |
| `habits/habit-form-fields/habit-emoji-selector` | Replaced the icon-only suggestion action with its localized text. Loading, focus, retry and error behavior remain. |
| `habits/habit-detail-screen` | Removed the ask row's glyph and rescue-plan badge glyph; the row, composer, proposal and upgrade actions remain. |
| `habits/reschedule-sheet` | Removed the heading glyph; Orbit attribution, disclosure and proposal actions remain. |
| `goals/goal-detail-drawer` | Removed the ask row's glyph; the text action and contextual request remain. |
| `upgrade/page` (web), `app/upgrade` (Android) | Removed the pitch glyph; plans and purchase states remain. |
| `upgrade/subscription-notice` | Removed the lapsed-plan heading glyph; the lapsed Orbit messages line uses `OrbitMascot` in place of a chat icon (#1780). Notices and recovery actions remain. |
| `upgrade/billing-dashboard`, `upgrade/play-billing-dashboard` (web), `upgrade/plan-summary-card` (Android) | Removed plan-summary glyphs; provider-specific management, facts and actions remain. |
| `review-moment/review-moment-sheet` (Android) | Removed the sheet glyph; rating copy, request and dismissal remain. The web review moment already uses text. |
| `ui/empty-state` | Retained Orbit rendering for its only Orbit-mark callers, `chat/chat-empty-state` on each platform, inside the conversation. Other callers use the Orbit mark. |
| `chat/breakdown-suggestion` | Retained the conversation-owned empty proposal mark; only conversation message bubbles render this component. |
| `chat/conversation` | Retained header, participant and pending-reply marks under the conversation rules. |

Vitest covers slot priority, summary handoff, refresh, retry, free-plan navigation and suppression on
both platforms. Empty and populated conversations retain the AI disclosure; the loaded summary
destination is covered explicitly. A hermetic Chromium Vitest composition counts visible insight slots and small static faces
at 412, 1024 and 1352 in English and Brazilian Portuguese for check-in, returning, loading, loaded,
error, free-plan and absent states. Native component tests cover semantics and two-line prose;
Android font rendering remains a device-verification boundary.

Habit completion feedback in `Orbit Hoje.dc.html` paints only the visible 28px radius-12 check,
never a halo, inside the transparent 48px target. Empty checks retain their status border over
`bg-hover`; completed checks layer `bg-hover-opaque` beneath the checkmark. Leaf and parent
controls retain one 2px focus outline with a 2px outward offset and motion-aware press scale.
Disabled, read-only and selection-status checks add no interaction paint.

### Lean Orbit answer amendment

The active conversation drawing reuses its small ghost Button row for follow-ups and the
existing neutral Show more disclosure for completed steps. These are the nearest drawn patterns;
no new token, size, radius, shadow or component framework is introduced. Follow-ups hug their
labels in one row with the existing 8 gap and an accessible group name, without a visible heading.
The full contextual question is sent once. The populated composer has no generic suggestion strip;
the empty state keeps its live starters and Ideas keeps its existing draft flow.

Validated parts retain API order and suppress duplicate legacy cards and prose. Query identity
suppresses repeated answer blocks. Pending previews keep approve, edit and reject, and later
terminal results stay with their original preview. Block-only final delivery receives one localized
completion announcement. Unknown sole blocks recover visibly. Short-text exceptions and the
complete family policy remain in DESIGN.md; live bilingual composition acceptance belongs to #26.

Proactive entries use the same leading block treatment after capability negotiation. The saved
notification text remains the Hoje entry label and the legacy recovery when parts are absent or
unusable. Inside the conversation a valid block replaces that prose, while the existing proactive
action and its opened, acted and status behavior retain their owners. Existing legacy entries can
adopt their first valid block without duplicating the message or resetting the action.

### Orbit question block amendment surfaces

The active Orbit Conversation drawing adds the question block to its report. Both clients use
BlockFrame, RadioRow, CheckRow and Input with the existing neutral recommendation copy. The scale
is five equal radio options, not a view switcher, with no initial selection and two end labels.
Slider wraps Radix on web and rn-primitives on Android: a 4px fg-3 track, primary fill, 24px thumb
inside a 48px target, radius 999 and one 2px focus perimeter. Native touch dragging and keyboard
input supplement the primitive's accessibility adjustments. The standard hover duration applies.

Required, acting, invalid, retry, offline, allowance, expired and answered states retain the same
shared controller on both platforms. Custom text replaces an exclusive choice and may accompany
multiple choice. The supplied progress count and local answered count are distinct. Success locks
and names every prompt and selected answer. Supplied text grows without clamping at 200% text.
Vitest covers controls, multipart transport, persistence, accessibility and geometry; device font
rendering and assistive technology speech remain manual verification boundaries.

## Focused gamification composition

`Orbit Astra Conversation.dc.html` adds profile-only, achievement-only, streak-only, achievements with streak, combined and empty
catalogue states for the negotiated gamification read. These compositions reuse BlockFrame,
the Progresso level row and ProgressBar, the existing achievement card and earned disc, and
the unchanged Progresso streak figure, DayStrip and read-only FreezeBank. A requested streak
keeps its own heading and saved query date; absent sources contribute no figures.
The frame retains its 16px inset and 12px content rhythm. All typography, surfaces, radii and
colours come from the granted primitives and tokens. Both locales and appearances share the
composition, with natural wrapping at enlarged text.

Refresh uses the saved query token and leaves the answer visible while acting or recovering.
The established Conquistas related action opens its Progresso detail. No unrequested streak,
profile achievement count, teaser or plan control appears. This scoped refresh exception follows
the carrying gamification work order; other compact read blocks keep their current actions.
