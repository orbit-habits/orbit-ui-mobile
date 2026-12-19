## Buttons

`PillButton` is the one pill CTA. `packages/shared/src/theme/button.ts` holds its geometry for both platforms.

- **Variants:** `primary` (accent fill, `--fg-on-primary` text, no glow), `secondary` (fg-1 fill, canvas text), `ghost` (transparent, inset 1.5px hairline-strong ring), `destructive` (status-bad fill), `caution` (status-overdue fill). `ConfirmSheet` builds its action row from `PillButton`, never from a hand-made pill.
- **Sizes:** `sm` is the default. `md` is only for the one primary action that ends a flow: a form submit, a Wrapped player action or the full-width action of a mobile overlay. A view shows at most one `md` pill. A small pill keeps its visible box and extends its hit area to 48. The extension never overlaps another target. Never tune a size for one call.
- **Action rows:** two or more pills that act on one section use one `ActionRow`, one size, one line at the trailing edge and a 12 gap. Ghost actions come before the filled action. The row wraps only when it cannot fit, and each line keeps the trailing edge. The result dialog and the prompt sheet are the exception: they stack a filled action over a ghost action, both `sm` and full width, with a 12 gap. The prompt sheet can add one quiet ghost action below.
- **Per-item actions:** an action on one list item goes in the trailing slot of that row, never in a pill below the item. Body feedback fills the whole rounded row, and only the innermost control under the pointer or finger shows a fill. While a nested action is hovered or pressed, it paints its own `--bg-hover` fill, and the row and its supporting text stay at rest, also under keyboard focus. Keyboard focus on the row or its action keeps the row lit, and the focused action paints `--bg-row-action`. In a write preview from Orbit, a row that is acting, completed or failed moves the slot to a line below only when the words and the slot do not fit side by side. Read blocks, the day summary and action chips keep the slot beside the words.
- **Width:** a lone CTA hugs its label, caps at about 360 in a wide container and never spans a desktop content column. Full width is only for the single primary action of a mobile overlay, a form submit at or below the mobile breakpoint and the primary CTA of a full-screen empty state. Empty-state actions hug their labels and follow the action-row rule.
- **Labels** start with a verb and have 1 or 2 words. Remove the words that the title already says. A confirmation button repeats the consequence ("Delete habit", never "Yes"). A quick option can have 4 words (see Voice in `DESIGN.md`), and so can the destination action of the result dialog. One surface has one label for each intent, and the name stays the same through the flow.
- **A submit stays enabled until the request starts.** Then it is disabled and `aria-busy`, it keeps its label and size, and its face pulses with `SkeletonFace`. Under reduced motion the face is still.
- **A waiting Apple sign-in pill keeps the Apple face**, because Apple fixes its colours, logo and title. It is disabled and `aria-busy` at 0.4 opacity.
- **Third-party sign-in marks keep their brand colours in both themes.** [Apple sign-in surfaces](../apple-sign-in-surfaces.md) holds the Apple rules. Both provider pills rest at 44, and Google has a 20 mark, a 10 gap and 12 side padding. At large text both pills wrap the title in a taller pill with the same 22 corner radius, and the mark stays on the first line.
- **Universal actions use `IconButton`:** refresh and retry (always `RefreshCw`), close and cancel, add, edit, delete, share, copy, search, settings, more, back, next, previous and expand. It is one borderless 48 target with a 44 round paint, a 20 glyph and a localized accessible name, which web also shows as a tooltip. An icon action alone below start-aligned text takes `edge="start"`, so its glyph starts on the text column. Centred states, rows and action rows keep the plain form. A busy action keeps its accessible name, and no visible label sits beside its glyph.
- **Text stays where it says more than a glyph:** the flow-ending primary action, the Google and Apple sign-in words, contextual requests, choices and destinations, menu rows, list rows and the drawn footer and sharing labels. `local/no-text-icon-action` holds the exact list, and the [icon action inventory](../icon-action-surfaces.md) holds the consumers. A text action can have a leading glyph. The empty goals invitation keeps one Create goal pill, primary below 768 and secondary from 768. API key creation has one plus entry that opens the labelled scoped and unscoped choices.
- **Press feedback:** `scale(0.96)` on pointer down, over 150ms with `ease-out`, as a CSS transition so that an early release returns smoothly. A `static` prop turns it off where motion distracts.
- **Orbit never sits on a filled pill or on a `--primary` fill**, because the moon is `--primary`. A pill that holds Orbit is `ghost`, and a filled action holds only its label.

## Overlay

One primitive covers the drawer, sheet, dialog and modal. It is a bottom sheet below the `sm` breakpoint and a centred dialog from `sm`. The result dialog is centred at every width. Each caller inherits its faults, so these rules are exact.

- **Web** uses the `Dialog` of `@base-ui/react` in `ui/sheet.tsx`. **Mobile** uses `@lodev09/react-native-true-sheet`. `local/no-gorhom-sheet` bans `@gorhom/bottom-sheet`, because it does nothing on the New Architecture in release builds. Never navigate in the same tick as a sheet close.
- **One close path:** take `{ sheetRef, closeSheet }` from `useSheetHost()`, pass `ref={sheetRef}` and call `closeSheet()` or `closeSheet(action)`. `onClose` runs only after the dismissal ends, so a caller never changes the open state itself. The one exception: when the account changes under a running tab, the overlay of the old account hides at once, so its content never shows.
- **Android wide sheets** stay attached to the bottom of the centred shell column. Web keeps its centred dialog from `sm`.

### Sizing and scroll

- An overlay is as high as its content. A fixed detent is only for long content and is never the default.
- An overlay is never higher than 85% of the viewport. Past that, it is a screen.
- The primitive owns exactly one page scroll container in each overlay. A caller never nests another one, and the container uses `overscroll-behavior: contain`.
- An overlay never opens scrolled away from its first line.
- The one nested scroll is `TimeField`: each of its columns scrolls its own values in a box of at most 220, through the `boundedBody` option. A column never hands its scroll to the body.
- A destination view with a time grid keeps one vertical scroller: the grid fills the height and the page does not scroll.

### Anatomy and dismissal

- The order is: a grabber (mobile only), a header (title, optional description, close), the body and a pinned footer. Both platforms apply the safe-area and keyboard insets.
- A sheet footer uses `ActionRow` with trailing `sm` actions, and a ghost dismissal before the filled action.
- The primitive owns the body padding: 8 top, 24 sides and bottom. The header has 16 top, 24 sides and 8 bottom. The action row has 16 top, 24 sides and bottom. A caller adds no second outer inset and no trailing spacer.
- A fixed date grid keeps its seven 44 targets: in a narrow panel the primitive steps only the side inset down the spacing scale.
- The panel is opaque `--bg-elev`, so its contrast is testable, over `--scrim`, and the scrim is a control. The radius is 28 at the top of a sheet and 20 all round from `sm`.
- Escape, a scrim press, the close button and Android back use one dismissal path. Escape closes the last opened overlay.
- A dirty form asks for a confirmation and never discards silently.
- On open, the background is inert and focus moves into the panel. A destructive confirmation focuses the least destructive action. On close, focus returns to the trigger, or to the nearest logical container.
- The overlay has all eight states: default, hover, focus, active, disabled, loading, error and empty. `design/canvas/Orbit Sobreposicoes.dc.html` draws it with short and long content.

### The result dialog

A flow that creates or changes a record ends in this dialog, never on an empty screen and never with a toast alone. A one-press or one-field change keeps its feedback in place: log, skip, select and reorder never open it. A confirmed change inside the conversation stays in the thread. The introduction is the exception, because its last screen shows the first habit.

- The panel is centred `--bg-elev`, radius 20, `PADDING.cardInset` and sh-3, over `--scrim`. It holds Orbit at 128 and happy, a title, one sentence and at most two actions.
- It has `role="dialog"`, a name from its title and a description from its sentence. Escape, a scrim press and Android back return to the surface below.
- The sentence comes from the saved record: what, which date and time, and where it lives. Use `Intl`, the clock setting and the account time zone. Each case is one full templated string.
- The filled action opens the place that the sentence names and takes focus. The ghost action starts another. It never dismisses itself.
- After a destructive flow, Orbit is Parado and does not hop.

### The prompt sheet

`PromptSheet` is a sheet in which Orbit offers one thing, on the one close path. A destructive confirmation and the end of trial dialog never use it.

- The header holds only the close control, at the end edge. The sheet title is its accessible name.
- The body is one centred column of at most 420: Orbit at 96, a one-line `h1` title, one `body` sentence in `--fg-2` and any extra content of the offer, with 12 gaps. A sheet error takes the place of the sentence.
- Orbit is Feliz in the offers that follow a milestone (referral, share and review) and Parado in the others. It is decorative, loops and never hops.
- The sheet fits with no scroll at 320 and 375 wide. A phone counts the height inside its safe areas. In a window below 624 high, Orbit shrinks to 48 and the gaps close. With extra content in a window of 700 or less, Orbit moves into the header row. A preview scales down, and the shared image keeps its full size.
- The footer stacks the actions as the result dialog does, and each sheet keeps every action that it has.
