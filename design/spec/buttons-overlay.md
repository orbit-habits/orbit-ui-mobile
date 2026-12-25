## Buttons

`PillButton` is the one pill. `packages/shared/src/theme/button.ts` holds its geometry for both platforms.

- **A button has the size of its word.** It stands at the left, on the side margin. It never fills the width and never stands in the middle.
- **`Ways` holds the two ways on:** the main button, and then the second way as plain text on the same line. A third way goes into a menu.
- **Variants:** `primary` (the accent fill), `secondary` (the ink), `ink` (the dark pill), `ghost` (plain text), `destructive` (plain red text) and `caution`. A calm screen has one `primary`.
- **Sizes:** `md` is 48 high with a text of 16, for the way on of a screen. `sm` is 44 high with a text of 15, for an action inside a row or a notice. Never tune a size for one call.
- **On the orange paper** the main button is white with the ink `#33150A`.
- **Labels** start with a verb and have 1 or 2 words. The button that confirms repeats the consequence ("Delete habit", never "Yes"). One intent has one label in the whole flow.
- **An action on one item** stands in its row, at the right. The row and the action never light together.
- **A submit stays enabled until the request starts.** Then it is disabled and `aria-busy`, it keeps its word and its size, and its face beats with `SkeletonFace`. Under reduced motion the face is still.
- **Third-party sign-in marks keep their brand colors in both themes.** [Apple sign-in surfaces](../apple-sign-in-surfaces.md) holds the Apple rules. Both provider pills have one shape and one width, and they rest at 44. The Google pill keeps its line, because the brand rules ask for it. At large text both pills wrap the title in a taller pill, and the mark stays on the first line.
- **Universal actions use `IconButton`:** refresh and retry (always `RefreshCw`), close, add, edit, delete, share, copy, search, settings, more, back, next and expand. The target is 48, the round paint is 44 and the glyph is 20 or 24. It has a localized name, which web also shows as a tooltip. `local/no-text-icon-action` holds the exact list.
- **Press feedback:** the face shrinks on pointer down (a pill to 0.95, a round control to 0.86). The target keeps its size.

## Overlay

The desk and the sheet are the two surfaces that come up over a page. Both stand on the opposite paper (`Paper tone="flip"`).

- **The desk** (`Desk`) holds the answers for the word in change. It belongs to its screen: at the bottom of a phone, at the right of a window.
- **The sheet** (`Sheet`) covers a part of a page: a menu, a filter, a confirmation, a share. It is at the bottom of a phone and in the center of a window.
  - **Below 768:** the page behind stays under `--scrim`. The insets are 26, and a title has 22 or more (a question has 28).
  - **From 768:** the veil is the paper of the page at 84 percent, with no blur, so that the page and the desk step back and the card is the one strong part. The card has a radius of 36 on its four corners and insets of 40 on the four sides. A question is 560 wide and its title is 36. A sheet with rows or fields is up to 680 wide and its title is 30. Between the title and the text there are 16, between the text and the buttons 32. A main button in a sheet is 52 high. The search palette follows the same language, up to 760 wide, and sits near the top so that its height can change.
- **Web** uses the `Dialog` of `@base-ui/react` in `ui/sheet.tsx`. **Mobile** uses `@lodev09/react-native-true-sheet`. `local/no-gorhom-sheet` bans `@gorhom/bottom-sheet`, because it does nothing on the New Architecture in release builds. Never navigate in the same tick as a sheet close.
- **One close path:** take `{ sheetRef, closeSheet }` from `useSheetHost()`, pass `ref={sheetRef}` and call `closeSheet()` or `closeSheet(action)`. `onClose` runs only after the dismissal ends, so a caller never changes the open state itself. The one exception: when the account changes under a running tab, the overlay of the old account hides at once, so its content never shows.

### Orbit on a sheet

- Orbit stands on the top edge of each sheet, near its right corner. `SHEET_SCENE` holds the act. `scene` gives a sheet another act, and `scene={null}` gives it none.
- The target `room` is a free place of 150 inside the sheet, for an act that needs a floor.

### The three shapes of a menu

`menuLayout` chooses the shape from the items, the same on web and phone:

| the items | the shape |
|---|---|
| each one is a choice of the same question | words in lines, with an accent point on the chosen one |
| more than three actions, each with an icon | two columns where each label fits on one line, else one column |
| all others | one plain row for each item, with its value or its switch at the right |

The deletion is the last item, in red.

### Sizing and scroll

- A sheet is as high as its content, and never higher than 88% of the screen, or than the window less 128 from 768. Past that, it is a screen.
- The primitive owns exactly one scroll container. A caller never nests another one, and the container uses `overscroll-behavior: contain`.
- A sheet never opens scrolled away from its first line.
- The one nested scroll is `TimeField`: each of its columns scrolls its own values through the `boundedBody` option.

### Anatomy and dismissal

- The order is: the title with the close control, the body and the ways on, which stay when the body scrolls. The top corners are 30 below 768. Both platforms apply the safe area and the keyboard insets.
- The primitive owns the padding of the body. A caller adds no second one.
- Escape, a press outside, the close button and Android back use one dismissal path. Escape closes the last opened overlay.
- A form with changes asks for a confirmation and never discards silently.
- A plain confirmation has a close X and no cancel button. In a deletion the safe way out is the main (orange) pill, and the deletion is the plain red word beside it.
- On open, the page behind is inert and the sheet takes the first focus itself. A destructive confirmation focuses the least destructive action. On close, focus returns to the trigger, or to the nearest logical container.
- An overlay has all eight states: default, hover, focus, active, disabled, loading, error and empty.

### The moment after a save

A flow that creates or changes a record ends in one moment, never on an empty screen and never with a notice alone. A one-press change keeps its feedback in place: log, skip, select and reorder never open it. A confirmed change inside the conversation stays in the conversation.

- It holds Orbit happy, a title, one sentence from the saved record (what, when and where it lives) and at most two ways.
- The sentence uses `Intl`, the clock setting and the time zone of the account. Each case is one full string.
- The main way opens the place that the sentence names, and it takes focus. The second way starts another. The moment never closes itself.
- After a destructive flow, Orbit is Parado.

### An offer of Orbit

`PromptMoment` is a full screen moment in which Orbit offers one thing. It is a trial, an invite, a piece of news, a referral, a share, a review or a permission. It holds Orbit, one title, one sentence and the ways, with a back arrow in the top line. A close, a swipe or the system back runs the same leave action. A destructive confirmation never uses it. It fits with no scroll at 360 by 640.
