> **At a glance** - interaction fill owners, neighbour clearance and platform geometry coverage.

# Interaction fill clearance

`INTERACTION_FILL_CLEARANCE` in `packages/shared/src/theme/interaction.ts` is the existing 8px
spacing step. Hover, held press and keyboard focus share the same clearance contract in `DESIGN.md`.

Web `app/(app)/today-shell.tsx` and calendar `calendar-options.tsx` reserve a 48px bell row around their 44px icon paint,
keeping the same vertical centre and trailing edge as the shared destination headers.
Web `today-shell` and Android `components/today/today-date-control.tsx` use 8px action gaps.
Android `components/navigation/notification-bell.tsx` and `notification-bell.styles.ts` keep the
count beside the shared icon action in a local unclipped wrapper, preserving the 44px centred
paint, transparent 48px target and 8px neighbour clearance. Its accessible action names the count;
the badge adds no action. Rounded paint checks follow every clipping ancestor at both text scales.
Web `components/navigation/notification-bell.tsx` retains its existing visible-overflow icon action.

| Surface | Web owner | Android owner | Reserved clearance |
|---|---|---|---|
| Single-choice option rows | `components/ui/radio-group.tsx`, `components/ui/select-check.tsx` | `components/ui/radio-group.tsx`, `components/ui/select-check.tsx` | RadioGroup reserves the shared 8px gap between RadioRow fills, including proposal wrappers, selected and disabled options. Horizontal radio groups retain their direction and the same clearance. Nested move-destination and native time-column scrollers reserve the gap in their own content containers; time-column selection offsets include it |
| Question scale | `components/chat/question-controls.tsx` | `components/chat/question-controls.tsx` | Five equal targets tile one row, each at least 48px wide and tall. Paint and selected or focus indicators stay inside a 4px inset on every side, retaining the shared 8px clearance between fills without gaps between targets |
| Habit row body and sibling actions | `components/habits/habit-row.tsx`, `app/globals.css` | `components/habits/habit-row.tsx`, `habit-row-styles.ts` | Body feedback replaces the complete radius-20 row surface; at least 8px inline and 4px block content clearance, existing family neighbour gaps, independent check/disclosure/menu/selection feedback, strong body-feedback hairline, reversible web surface transition and immediate press/reduced-motion paint and a centred 28px check inside its 48px target; enlarged text and measured narrow metadata overflow retain first-title-line controls in the existing supporting-footer composition |
| Habit detail pencil, reading heading and history | `components/habits/habit-detail-screen.tsx` | `components/habits/habit-detail-screen.tsx` | One 48px pencil owns its own fill; the static reading title retains 8px group gaps and has no rename fill. History's past, future, unavailable and loading branches share the main calendar's distributed 34px disc allocation inside unchanged full-column targets |
| Notification rows | `components/navigation/notification-row.tsx`, `app/globals.css` | `components/navigation/notification-row.tsx` | The full radius-12 row owns body hover, press and focus feedback for read and unread records, including behind delete. Delete remains a sibling 48px target with independent 44px round feedback. Hovering or pressing delete paints only its own `bgHover` circle and keeps the row at rest; the row fill returns when the pointer moves from delete to the row body. Keyboard focus on delete keeps the row lit, with a `bgRowAction` circle on top |
| Grouped list rows | `components/ui/list-row.tsx`, `app/globals.css` | `components/ui/list-row.tsx` | Rows without a sibling action retain their 8px inset paint. With an action, the complete radius-12 row owns body feedback behind both controls. Hovering or pressing the action paints only its own round `bgHover` fill and keeps the row at rest; 4px block margins retain 8px between neighbouring fills |
| Column list rows and column check rows | `components/ui/list-row.tsx`, `components/ui/check-row.tsx`, `app/globals.css` | `components/ui/list-row.tsx`, `components/ui/check-row.tsx` | 8px inline extension leaves 8px inside the page inset; a trailing row action gets an 8px control gap inside one full-row feedback shape that only the body lights, with 8px inline content clearance |
| Timing sheet field rows | `components/ui/list-row.tsx`, `app/globals.css` | `components/ui/list-row.tsx` | Field placement keeps targets, hover, press and focus feedback on the field column edge, with 8px internal inline content clearance and inset focus. The timing questions, optional end disclosure and add-time action share this placement |
| API key expiry question | `components/ui/list-row.tsx`, `app/globals.css` | `components/ui/list-row.tsx` | Set expiry? uses field placement in the API key sheet: target, hover, press and focus feedback stop at the field column edge, with 8px inline content clearance, and its title wraps at large text |
| Habit and goal field rows | `components/ui/list-row.tsx`, `app/globals.css` | `components/ui/list-row.tsx` | The More details avoid switch, slip alert, Ends someday? disclosure, template, parent, tag and goal rows, and the goal Add deadline row use field placement, so press, hover and focus paint end on the field column edge |
| Personal check rows, including calendar selection | `components/ui/check-row.tsx`, `app/globals.css` | `components/ui/check-row.tsx` | The existing comfortable 56px checkbox target contains 40px paint with 8px internal padding and neighbour clearance. The calendar day circle keeps its 24px layout width and 16px end inset, with 16px transparent hit extensions and a 16px label gap |
| About account fact | `app/(app)/about/page.tsx`, shared column CSS | `app/about.tsx`, `components/profile/about-account-fact.tsx` | 8px inline extension leaves 8px inside the page inset |
| Calendar import events | `components/calendar-sync/calendar-sync-event-row.tsx`, shared column CSS | `components/calendar-sync/calendar-sync-event-row.tsx` | 8px inline extension leaves 8px inside the page inset |
| Pills and icon pills | `components/ui/pill-button.tsx`, `app/globals.css` | `components/ui/pill-button.tsx` | Existing 12px action gaps accommodate focus rings; the 2px hit extension paints nothing |
| Daily summary and proactive Orbit line | `components/today/today-astra-line.tsx`, `app/globals.css` | `components/today/today-astra-line.tsx` | The full-line action contains its hover and pressed overlay and uses an inset focus indicator |
| Compact focus groups | Weekday pills, segmented controls, profile theme choices and explicit control focus utilities | Existing inset focus pressables on the corresponding surfaces | Explicit outward focus offsets become inset where adjacent controls can have an 8px gap |
| Segmented view tracks | `components/ui/segmented-control.tsx` | `components/ui/segmented-control.tsx` | Full-segment fills retain 8px gaps, 8px inline label padding and 48px targets. The track keeps 4px block padding and no inline padding. Android paints the position ring as an absolute overlay, excluding it from label measurement. Unit cases compute at least 8px spare for all four Portuguese calendar labels in a 288px frame |
| Menu item focus | `components/ui/dropdown-menu-content.tsx`, `app/globals.css` | `components/ui/dropdown-menu.tsx` | Web keeps the single focus indicator inside the existing row fill, preserving 8px before the account header and adjacent content; native row press paint remains inside its existing target |
| Chips | `components/ui/chip.tsx`, `app/globals.css` | `components/ui/chip.tsx` | Existing internal fills and inset focus indicators |
| Month and range day grids | `app/(app)/calendar/page.tsx`, `app/globals.css`, `components/calendar/calendar-grid.tsx`, `components/calendar/calendar-range-view.tsx`, `components/dates/month-grid.tsx`, `components/dates/month-selection.ts`, `components/dates/day-cell.tsx` | `app/(tabs)/calendar/_components/calendar-grid.tsx`, `app/(tabs)/calendar/_components/calendar-range-view.tsx`, `components/dates/month-grid.tsx`, `components/dates/month-selection.ts`, `components/dates/day-cell.tsx` | Full-column targets stay transparent; hover, press, focus and position rings paint on the existing 34px discs. Mobile discs grow with the system text size, as the DayCell row of `design/spec/primitives-kit.md` states. Disc centres distribute within the existing 44px allocation. Seven 34px discs require at least 286px for 8px gaps. Below 364px, the web destination grid reclaims exactly 4px from its trailing inset, leaving 12px there and preserving the leading 16px gutter. The frame remains inside the 316px client column with no horizontal overflow, providing a 288px grid at 320px without changing the shell's 4px stable scrollbar |
| Calendar day detail | `components/calendar/calendar-day-detail.tsx` | `app/(tabs)/calendar/_components/calendar-day-detail.tsx` | Touching rows retain their drawn layout and 16px inline label insets; paint sits 8px inside the block edges and checkbox target; the card retains 24px padding |
| Calendar month navigation | `app/(app)/calendar/_components/calendar-shell.tsx` | `app/(tabs)/calendar/_components/calendar-shell.tsx` | Chevrons use the shared 44px ghost action and transparent 48px target, with 8px layout gaps. Target assertions include the transparent extensions. The picker retains 32px paint width with 48px height and a transparent 48px target. Its month group uses an 8px gap and 4px trailing padding to keep expanded targets separate |
| Pushed header back controls | `components/ui/app-bar.tsx` | `components/ui/app-bar.tsx` | The back fill retains its padding and reserves an 8px layout gap before its title |
| Composer trailing actions | `components/shell/composer.tsx` | `components/shell/composer.tsx` | Paste or Clear, Add or Stop and Send share an 8px gap inside the field; the first slot shows Paste with empty text when clipboard reading is available and Clear with typed text while idle; each target remains 48px, with one inset primary focus indicator and an opaque canvas separator on accent fills |
| Destination tab focus | `components/navigation/bottom-tab-bar.tsx`, `app/globals.css` | `components/navigation/bottom-tab-bar.tsx` | The single focus perimeter sits 8px inside the full-column target, including at the page edge and in forced colors |
| Wide sidebar brand controls | `components/shell/shell-wide.tsx`, `components/navigation/notification-bell.tsx` | Web-only navigation chrome | The bell, theme and collapse use IconButton: centred glyphs in 44px round paint with transparent 2px hit extensions. In the expanded rail, the theme action and the collapse toggle sit at the two ends of the second header row, and the bell sits at least 12px after the lockup on the first row. In the collapsed rail, the three controls stack with a 12px paint gap. Each gap reserves at least 8px around interaction feedback inside the unchanged 232px and 96px rails. The passive inbox bell keeps the same 44px box and glyph and count placement, without an interactive target |
| Unscheduled habit child explanation | `components/habits/habit-detail-screen.tsx` | `components/habits/habit-detail-screen.tsx` | Both platforms reserve 8px above the explanation, covering the menu control's outward focus indicator plus the shared clearance |
| Progresso bar chart and Orbit metrics and period insight | `components/ui/bar-chart.tsx` | `components/ui/bar-chart.tsx` | Transparent full-height columns paint feedback only on their own bar using the existing selected-bar foreground. No column background or column focus box approaches a neighbour. One inset focus indicator follows the padded moving readout and the live radio `:focus-visible` state, including a keyboard press after pointer focus and dense series; all columns remain visible without horizontal scrolling |
| Calendar time grid | `components/calendar/calendar-time-grid.tsx` | `app/(tabs)/calendar/_components/calendar-time-grid.tsx` | Timed lanes retain 8px separation and inset focus; all-day rows retain 8px gaps and column padding; full-column date headers compose rounded hover, held press and focus paint inset by the shared 8px clearance from their cell edges and the pinned time gutter, with one inset focus indicator and press-only scale suppressed by reduced motion |
| Picker and checklist template rows | `components/ui/picker-row.tsx`, `components/habits/checklist-templates.tsx` | Same paths | The complete radius-12 row owns body feedback behind the supporting count, disclosure and trailing action. Template delete retains its independent round feedback and loading action, and its hover or press keeps the row at rest; template neighbours reserve 8px |
| Orbit habit block rows | `components/chat/habit-block-row.tsx` | Same path | Body feedback paints the complete radius-20 card behind the independent trailing check or supplied metric; the check's own hover or press keeps the card at rest; supporting text and proposed titles retain their contrast foregrounds |
| Calendar import selection | `components/calendar-sync/calendar-picker-section.tsx`, `components/ui/check-row.tsx` | Same paths | Shared personal rows reserve label padding and an 8px checkbox gap; event body feedback fills the complete radius-12 row behind the sibling disclosure and dismissal, with 8px inline content clearance and independent action feedback. Hovering or pressing the disclosure or dismissal keeps the row at rest |
| Goal titles and expanded personal text | `components/chat/goal-list-card.tsx`, `components/ui/personal-text-details.tsx` | Same paths | The 8px negative inline margin is part of the control box; the adjacent content reserves 8px and focus stays inset |
| Truncated sheet titles | `components/ui/sheet.tsx`, `app/globals.css` | `components/ui/sheet.tsx` | Only measured truncation creates a control. Its text box keeps the existing 8px padding and radius 12, with an inset focus indicator and the header's 16px gap before Close. Fitting headings have no interaction fill |
| Toast text action | `components/ui/toast.tsx` | `components/ui/app-toast.tsx` | The 4px negative margin on the text action is inside the toast padding and retains clearance from adjacent content; the close control is a PillButton |
| Login legal sentence, including the callback email step | `app/(auth)/login/email-step.tsx` | `components/auth/email-step.tsx`, `app/login-styles.ts` | Terms and privacy links share 24px line spacing; web labels stay whole so their native focus outlines cannot span neighbouring links |

The composer slot reaches two surfaces on both platforms: the habit detail dock
owned by `app/(app)/layout.tsx` on web and `app/_layout.tsx` on Android, and the full-screen Orbit
conversation owned by `components/chat/conversation.tsx`. They all use `components/shell/composer.tsx`.
The slot swaps Paste and Clear without changing the attachment tray, Send target or pill radius.
When the whole placeholder cannot fit beside the text-action slot, both text actions move into the
existing Add menu: Paste is its first item with empty text, and Clear is its first item with typed
text. Empty and typed fields keep the same width. Placement
follows the measured placeholder at the current column width and text size. Recording, transcribing,
sending, offline and limit states omit both text actions.

Owners are relative to each app. Negative offsets on calendar time markers and decorative habit
progress SVGs do not paint interaction fills. ActionRow's negative vertical margin compensates its
transparent hit padding. Small pill hit pseudo-elements remain transparent in every interaction state. The habit pencil and
column rows retain separate transparent 16px inline hit extensions around their 12px paint.
The row action boundary keeps the transparent extension inside its separate action gap.
Geometry checks measure transparent reach separately from paint. Fill and focus inspectors follow
the actual element or pseudo-element owner, including in forced colors, while row content keeps
its drawn insets and calendar navigation keeps its drawn position.

The web layout inventory visits destination, pushed, authentication, onboarding and public screens
at 320, 412, 600, 1024 and 1352px in both locales. It checks hover, held press and focus-visible using
computed paint and geometry. Structural wrappers are not separate visual neighbours; their text,
graphics and painted controls are. PersonalTextAction's visual copy belongs to its overlaid control.
The title's Chromium unit regression exercises the same inspector without an app server.
Neighbours share the nearest fixed-position ancestor, including the control itself, or the
document when there is none. Shell scroller content and pinned bottom chrome are separate paint
regions. An aria-hidden, non-interactive SVG inside the same input wrapper belongs to that field.
Only explicitly marked library focus guards are skipped. The inventory captures each control's
role, accessible name and occurrence order. A control recreated after an overlay closes is rebound
once against that inventory; a missing identity fails. Every captured control is visited once.
The reached control is measured and the overlay dismissed before continuing.
The destination sweep waits for interaction and overlay animations to settle, and measures each
dialog or menu as a foreground paint region. Its backdrop belongs behind that region. The shell
root in `components/shell/shell-wide.tsx` isolates page stacking so floating actions cannot cover
portalled menu items.
A new conversation closes through its localized header control, preserving the draft and underlying
route; other entered overlays use Escape. Focus transfers wait for the reached control, and an
off-screen skip link is measured at that destination rather than treated as still visible.
Composer textareas measure their explicitly marked input-row paint owner, including after either
focus transfer; the mounted-owner regression rejects a neighbour within 2px of that row.
When the conversation loads on demand, its dialog temporarily holds focus. The guard waits for
the focused composer input or disabled-state composer root before measuring its paint. The wait
retains the bounded action timeout, and a collision after loading still fails.
Graphics clipped by a screen-reader-only ancestor are not visible neighbours.
Keyboard modality does not traverse an unrelated input. Each case reports the inspected-control
and skipped-sentinel counts, and bounded active-control reads retry once before failing.

The inspector measures painted boxes and visible text or graphics on both sides. Transparent
target-only geometry is excluded. Text neighbours use their text ranges rather than transparent
control boxes. Adjacent time-grid date headers are explicitly marked as contained cell paint:
their fills and inset focus indicators remain inside their unchanged column boxes. The header's
empty pinned gutter corner is a painted neighbour when horizontal scrolling brings it under a
column. Header feedback sits 8px inside the target with the target's 8px radius; static grid lines
belong to the containing cell on both platforms. The exemption permits adjoining cell boundaries, never a
fill extending outside its cell or covering content. Chromium unit cases measure all seven week
headers in both locales at 320, 412, 600, 1024 and 1352px during hover, held press and keyboard
focus. Android presses each mounted header and checks all four resolved fill insets against the
shared clearance while keeping the column width and day action.

The web time grid uses horizontal snapping with the time gutter as scroll padding.
A day that fits the gutter-adjusted viewport, allowing its existing 4px trailing fill inset,
uses mandatory snapping and a leading-edge snap area to prevent a narrow free-pan strip. Its fractional, mid-column and
terminal offsets settle on a day boundary, retaining the header fill's 8px clearance.
A wider day uses proximity snapping and keeps its full header, any-time cell and hour column as covering snap areas, so the
reader can pan within the day to reach enlarged dates and every concurrent lane.
Vertical scrolling remains unsnapped. The opening position still selects today's column;
trailing space keeps the last boundary reachable in every week.
Android places the time gutter beside a separate, clipped horizontal column scroller in a flex row;
its columns cannot scroll beneath the gutter. Chromium shell cases mount the live week grid at
compact and wide widths, including 320px and doubled text, after small, mid-column and terminal
offsets while retaining arbitrary vertical offsets. Wheel, keyboard and scroll-into-view cases
retain their settled position through a refetch and a viewport-height change.
When a refetch shortens the pinned pane, web extends the hour tail and restores a clamped offset.
Android reserves the retained offset plus viewport height in both synchronized scroll containers.
Both retain upward scrolling after the pane or viewport changes.

The mounted native `calendar-time-grid.test.tsx` exercises the actual header and InsetFocusPressable
in both themes and locales. Its real installed Hover gesture uses the registry and event receiver
boundary, with guards for attachment to the complete header, non-canceling JS routing and lifecycle
cleanup. Cases retain overlapping hover, press and focus, cancellation, failure, independent columns,
remount, reduced motion and exact date activation. The detector attaches directly to the full control
inside the static grid-line wrapper; its states paint the separate radius-8 child with four-edge
clearance while the target stays transparent. The paired web owner test retains the
contained-cell and inset-focus markers and verifies that pointer and focus transitions leave date
selection unchanged until activation. Computed web hover and cell geometry remain owned by the
existing Chromium and layout checks; the native receiver and host styles do not execute Android
MotionEvents or prove device rendering.

Android's style regression renders the actual habit header with its static emoji, named pencil and summary,
and the shared row, pill, icon pill and chip with adjacent controls. Yoga measures the resolved
pressed and focused styles, including their painted descendants and outlines. This proves the
style layout contract; it does not claim device rendering evidence.
The habit detail composer retains the screen gutter on both sides of its field at every width,
including in the capped wide column. The mounted shell style cases cover both locales while
pressed and focused, retain the field's size and measure its 12px gap to the retry action.

The Progresso fixture supplies zero, partial and complete bars. Chromium checks that every hover
and held-press feedback mark has exactly its own bar bounds, including dense daily and weekly
series in both locales and forced colors. Each full-height target remains transparent. One visible
keyboard indicator follows the bounded moving readout, with space around its text. Android checks
the same bar ownership and foreground changes through mounted radio pressables and installed hover
gestures. The calendar inventory measures every month and range disc without exempting adjoining
cells from neighbour clearance.
Each native chart column keeps its existing radio Pressable inside a memoized installed Hover
gesture, attached to the complete target without a layout wrapper. Manual activation,
non-canceling JS callbacks and terminal cleanup keep hover separate from touch and keyboard
selection. The mounted chart owner routes complete events through the real registry and receiver,
covering independent columns, overlapping press and focus, stable date keys and removed-handler
cleanup. Feedback stays static, including under reduced motion. This JS boundary does not execute
native attachment or Android MotionEvents; physical pointer and accessibility acceptance remain
device checks.

## Habit completion shape

Completion hover and press paint only inside the visible 28px radius-12 check, never a halo.
Leaf completion and parent progress share this shape inside a transparent 48px target. Empty
checks use `bg-hover` while retaining their 1px status border and readable partial progress;
completed checks layer `bg-hover-opaque` over their resting neutral fill, beneath the checkmark.
One 2px focus outline follows the check shape with a 2px outward offset, inside the target.
Press retains scale 0.96 when motion is enabled and stays still with reduced motion. Disabled and
read-only checks add no interaction paint.

The clearance amendment also touches the paired `ui/pill-button`, web `ui/pill-action-style`,
`ui/list-row`, `ui/check-row`, `ui/segmented-control`, `ui/weekday-picker`, `shell/composer`,
calendar header owners and profile preference content. Focus feedback stays within pill paint;
composer content reserves the shared clearance at its field edges. Wide sidebar search and
collapsed navigation centre their glyphs, with 8px between row fills.

Loading month and range grids use the paired `dates/day-column-content.tsx` allocation, matching
the loaded disc size and centre without changing transparent columns. The paired notification
bell owners use the shared IconButton for every interactive placement, with a centred glyph and
an independent corner count. Web `interaction-surface-sweep-<destination>-<locale>.test.tsx` mounts each of the four destinations in each locale
(the calendar runs its 1100 and 1440 widths in `interaction-surface-sweep-calendar-wide-<locale>.test.tsx`, to keep each file under the test file budget)
through `support/interaction-surface-sweep.ts` and discovers their controls and opened sheets from the rendered DOM; it rejects adjoining cells
that fail clearance instead of exempting contained paint. Native style cases discover glyphs in
the mounted bell, icon primitive, calendar header, row actions and composer alongside the fill
owners above. These checks prove rendered web geometry and resolved native styles, not device paint.

The paired `navigation/root-notification-header.tsx` owners retain a 48px content allocation above
the existing 24px bottom inset when the bell paint becomes 44px; its transparent reach remains 48px.

## Native measurement owners

`apps/mobile/app/(tabs)/calendar/_components/calendar-day-detail.tsx` uses the shared 8px
inset for read-only habit disclosures as well as loggable rows.
`apps/mobile/components/shell/composer.tsx` reserves the ordinary input label and the
allowance placeholder together at enlarged text, matching the web composer input grid.
Its hidden measurements share the actual text column width and remain inaccessible.
Style guards distinguish 44px icon paint from the transparent 48px hit target, retain
34px calendar discs and selection rings, and measure 8px gaps between painted neighbours.

The paired `components/ui/check-row.tsx` owners centre the 24px glyph inside 40px paint
with 8px internal padding. Chromium guards retain the standing 8px inline and 4px block
breathing-room rule and compare glyph and fill centres within 0.5px during hover, press
and focus. Android discovery checks both centring and padding for normal and calendar-day
checkboxes, calendar chevrons and other icon owners. The paired `ui/list-row` owners
reserve the complete label before wrapping trailing theme choices at enlarged text. The paired `ui/app-bar` owners reserve
8px before their titles. Web `app/globals.css` keeps chip focus inside its existing paint,
matching Android's `ui/inset-focus-pressable` and covering onboarding and Wrapped choices.

The paired `ui/icon-button.tsx` owners preserve the existing ghost border for calendar
chevrons while retaining the shared painted size and transparent target.


## Notification feedback contrast

The unread card retains its resting fill beneath one full-row overlay. Read rows use the same
overlay over the canvas. Every title, timestamp, body and destination line uses `fg1` or `fg2`.
The destination glyph uses `fg3`; the unread dot uses `fg1`. Delete retains `statusBad`.
The opaque `bgRowAction` circle uses the canvas ink in dark and white in light to keep the
red glyph above its 3:1 floor and the action feedback above the 1.25 surface-step floor.
A second translucent hover overlay would drop the glyph below 3:1 in both themes.

| Theme and row | Lit surface | Title `fg1` | Supporting text `fg2` | Destination glyph `fg3` | Delete glyph on row | Delete glyph on own feedback | Action feedback step |
|---|---|---|---|---|---|---|---|
| Dark unread | `#313133` | 11.818 | 7.857 | 4.029 | 3.409 | 5.225 | 1.533 |
| Dark read | `#28282A` | 13.395 | 8.906 | 4.567 | 3.865 | 5.225 | 1.352 |
| Light unread | `#E4E4E4` | 13.656 | 7.858 | 4.358 | 3.752 | 4.770 | 1.271 |
| Light read | `#DFDFE0` | 13.038 | 7.502 | 4.161 | 3.582 | 4.770 | 1.332 |

Under hover and press, delete paints one `bgHover` circle on the resting row, so its glyph keeps
the values of the Delete glyph on row column. The Delete glyph on own feedback column applies to
keyboard focus only.

The mounted Chromium unit regression and the hermetic layout guard share the computed paint
inspector. Both compare the painted box and radius to the complete read and unread row through
body hover and held press, and to the delete circle alone through delete hover and held press. The unit regression also covers keyboard focus and computed
text and delete contrast in both themes and locales. The Android style regression presses both
sibling controls in both themes and checks full-row absolute edges, radius, focus retention and
release, independent delete activation and contrast. These checks prove style ownership and
browser geometry; native device rendering remains outside their evidence.


## Sibling action audit

The paired ListRow primitive carries the full-row treatment into Perfil API keys and Assinatura
invoice history. Checklist templates use a separate stacked row and receive the same treatment.
Calendar import selection, review dismissal and disclosure share the full event row feedback.
PickerRow covers linked habits, goals and tags, plus contextual picker controls supplied by callers.
Orbit HabitBlockRow covers answer options, habit lists, day summaries, rankings and period insights.
Their body feedback includes the supplied trailing control or metric.

Full-row feedback is the sole interaction overlay. Legacy body backgrounds, body pseudo-elements
and column outset layers do not add hover, press or focus paint beneath it. Calendar selection
and blocked-event fills retain their resting colors while the full row owns feedback. The keyboard focus
perimeter belongs to the whole row, and web focus scrolling reveals that complete perimeter.
Geometry coverage compares every hover-colored paint with the row box and rejects additional
body paint in grouped lists, column lists, pickers, habit blocks and calendar import rows.

The main HabitRow already replaces the complete row surface and retains independent completion,
disclosure and overflow feedback. EventRow has either one complete body control or static text
with a trailing action in its current consumers. Personal CheckRow retains its distinct disclosure
and checkbox controls from the form contract, including calendar-day circles. GoalListCard and
preview titles expose text disclosure or rename fields beside static figures or separate field
actions rather than a row-body surface. Tag editors and pending operation editors use input fields
with separate save, cancel or remove actions. RecordListCard uses static record content and an
independent mark-read action. These surfaces have no split row-body fill to replace.

## One fill under the pointer (#2057)

Only the innermost control under the pointer or finger shows a hover or press fill. A row,
card or tile lights from its own body. While a nested control is hovered or pressed, the parent
stays at its resting background, and the nested control paints its own `bgHover` fill. The parent
fill returns when the pointer moves from the nested control to the body. Keyboard focus keeps its
existing rings and the parent fill. While a nested control is hovered or pressed, the parent fill
and its supporting text swaps stay at rest, also under keyboard focus on the body.

On web, a nested control is any enabled `button`, `a[href]` or `[role="button"]` inside the surface
other than its `.orbit-list-row-body`. Fine pointers exclude a nested `:hover` or `:active`. Coarse
pointers exclude only a nested `:active`, because a touch browser can keep `:hover` on the last
tapped element.

| Platform | Shared owner | Consumers |
|---|---|---|
| Web | `.orbit-list-action-surface` and `.orbit-notification-surface` in `app/globals.css` | ListRow with an action, PickerRow, HabitBlockRow, checklist template rows, calendar import event rows and notification rows |
| Android | `isSurfaceHighlighted`, `nestedPressFill` and `useSlotPressFeedback` in `hooks/use-row-feedback.ts` | ListRow with an action, PickerRow, HabitBlockRow, checklist template rows, calendar import event rows and notification rows |

HabitRow already lights only from its body on both platforms. PickerRow and HabitBlockRow on
Android light from the body alone and read their caller-rendered controls through one slot:
`useSlotPressFeedback` takes the slot's bubbling touch and pointer events, so a pressed or
hovered check, disclosure or trailing button rests the row even while the body holds keyboard
focus. On web, the HabitBlockRow proposed title reads `--orbit-list-row-secondary`, so it swaps
only while the row is lit.

Web `__tests__/components/ui/nested-control-fill.test.tsx` hovers and presses each nested control
in Chromium for the notification row, a ListRow action, a calendar import event row and an Orbit
habit block row with its check. It asserts the resting parent background, the nested `bgHover`
fill and the parent fill after the pointer returns to the body. It also hovers each nested control
while the body holds keyboard focus and asserts the resting parent fill and text colours, and the
resting proposed habit block title. `e2e/layout/nested-control-fill.spec.ts` repeats the hover,
press and return checks on the
Avisos screen, the checklist templates sheet and the calendar import sheet. Android
`__tests__/components/ui/nested-control-press-feedback.test.tsx` drives press, hover and focus
on the same three surfaces, and a slot touch or pointer over the keyboard-focused body of a
proposed HabitBlockRow and PickerRow, and `__tests__/components/habits/checklist-templates.test.tsx` presses
and hovers the template delete.
