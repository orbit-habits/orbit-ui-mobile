# Primitives kit
Read this file when you add or change a part. Build each part on web and on the phone with the same name, props and behavior. A path is under `apps/web/components/` or `apps/mobile/components/`, and one that starts with `app/` is under `apps/mobile/app/` or `apps/web/app/`. The props of the kit are in `packages/shared/src/contracts/kit`.

**Headless behavior, Orbit visuals.** A part takes its behavior from Base UI or Radix on web and from the platform or rn-primitives on the phone, and its look from the tokens. Writing focus, dismissal or keyboard handling again is a defect when a headless part exists.

**A part takes its colors from its paper.** It never asks which theme is on.

| Primitive | Key specs | Web | Mobile |
|---|---|---|---|
| Paper | the paper of a part: `page`, `flip` (the opposite) or `moment` (orange) | `kit/paper.tsx` | same |
| BigTitle | Space Grotesk 32/600, one or two even lines, the second in the accent. `max` sets the largest size, `plain` keeps the ink | `kit/big-title.tsx` | same |
| Words | `Lead` 16/1.45 fg-2, `Caption` 13/1.45 fg-3, `SectionHeading` 17/600 | `kit/words.tsx` | same |
| Ways | the main button with the size of its word, at the left, and the second way as text on the same line | `kit/ways.tsx` | same |
| Desk | the answers of the word in change, on the opposite paper, corner 30, padding 24 and 38. At the bottom of a phone, and at the right of a window with the size of its content | `kit/desk.tsx` | same |
| Sentence | 27/44, 500. `SentenceWord` is a button in the accent with an underline of 2, and its box is as high as its line. In change, it is an orange block with radius 11. `SentenceQuestion` is the one question of now | `kit/sentence.tsx` | same |
| Answers | the answers as pills of 16, 44 high on `bg-elev-2`, 8 apart, in a line that wraps or in one line that scrolls. The chosen one is filled with fg-1 and its text is bg. The large one is 56 high | `kit/answers.tsx` | same |
| OptionGrid | the doors to other questions, as tiles 76 high (66 on a small phone), 8 apart, three in a row on a phone. Each has an icon of 24 and one or two words. A tile with an answer has a check mark on its icon | `kit/option-grid.tsx` | same |
| NumberStepper | the number at 46/600 between two round controls of 44, with its unit. The number takes typing | `kit/number-stepper.tsx` | same |
| HourRuler | the hours of a day in one line. A sideways drag, an arrow key or a press chooses, and Orbit stands on the hour. A finger that scrolls the page over it changes nothing | `kit/hour-ruler.tsx` | same |
| Band | crosses the full width in orange. The old value is struck out, the new one is large, and two ways are below | `kit/band.tsx` | same |
| DayCircle | the days of a period, or the last turns of a habit, as points in a circle round its center. The name for a screen reader says the count | `kit/day-circle.tsx` | same |
| HabitMark | the emoji of a habit, or the first letter of its name in a quiet circle of `--bg-elev-2`. It is hidden from a screen reader, because the name stands beside it | `kit/habit-mark.tsx` | same |
| DayDial | the habits of the day on a ring round Orbit. The one in front is 24/600 (36 in a window) with its object, its emoji or its letter, its round check of 46 (60 in a window) and its quiet actions, which are icon buttons only (face 36, target 44). Its title has at most 2 lines and the others 1. One number, the position of the wheel, drives every habit, so the ring follows the finger one to one. A habit near the top or the bottom of the ring goes out of view, so no habit is cut | `kit/day-dial.tsx` | same |
| Facts | two or three numbers of 24/600, each with one caption of 13 | `kit/facts.tsx` | same |
| HabitCheck | a circle of 24 with a line of 2, in a target of 48 by 52, or 46 and orange for the habit in front (60 in a window). A sub-habit on the dial has 20. Done is fg-1 with the tick of the paper color. `PartDots` shows the sub-habits of a closed habit | `kit/habit-check.tsx` | same |
| TopBar | 48 high: the way back or the views at the left, at most two tools at the right. `FlowTop` has a point for each step. `TopTool` is a round tool of 44 | `kit/top-bar.tsx` | same |
| Screens | `PageScreen` scrolls, `SentenceScreen` holds a sentence and its desk, `MomentScreen` holds one idea on its paper. Each one gives its scene to the shell | `kit/screens.tsx` | same |
| SceneSlot | the place of the 3D. The page works before it and without it | `kit/scene-slot.tsx` | same |
| PageSkeleton | the page while its data loads, in the shape of the page. All the shapes beat together, a line at a time, from the place of Orbit | `kit/page-skeleton.tsx` | same |
| TabBar | four icons of 24 and the round create button of 44 in the middle. The active icon is fg-1 with one accent point. No word, no line, no color of its own. Each icon has a name for a screen reader | `navigation/bottom-tab-bar.tsx` | same |
| SideRail | the side column of a window: 204 wide, or 84 when closed. The brand row, the four places with an icon and a word, the create line, the menu of the account and the tools | `shell/shell-wide.tsx` | none |
| Composer | one line over a rule of 1.5, 52 high, with attach, voice and send at the right. It grows to 5 lines | `shell/composer.tsx` | same |
| ListFilter | the one line that filters the habits of the open view in place: an `Input` with its placeholder as its name, up to 480 wide, and a clear control only when there is text. `TodayDayRow` is the date between its arrows, the count and the menu of the list, always in one line. `SelectTop` is the close control, the count and `Select all` | `today/today-top.tsx` | same, and `today/select-top.tsx` |
| SegmentedControl | 2 to 4 views as words of 22/600. The chosen one is fg-1 and the others are fg-3 | `ui/segmented-control.tsx` | same |
| ListRow | at least 56 high, the title 16/500, one line of 13 below it, a value or a control at the right. A `danger` row is red text | `ui/list-row.tsx` | same |
| Switch | 44 by 26, on is orange, off is `--track-empty`. The whole row is the target | `ui/switch.tsx` | same |
| Radio | a round mark of 24, with a point when chosen | `ui/select-check.tsx` | same |
| Checkbox | the round check in a list to select | `ui/checkbox.tsx` | same |
| CheckRow | a row that is one check, with a required label. An error replaces its second line | `ui/check-row.tsx` | same |
| IconButton | a round control in a target of 48, the paint 44, a glyph of 20 or 24, a name and a tooltip on web | `ui/icon-button.tsx` | same |
| PillButton | see [Buttons](buttons-overlay.md) | `ui/pill-button.tsx` | same |
| Input | one line over a rule, with a visible label or the question above it. No box | `ui/input.tsx` | same |
| OtpInput | 6 numbers over one real input. A paste of the whole code works | `ui/otp-input.tsx` | same |
| TimeField | the exact time, 24-hour value with a 12 or 24 hour view | `ui/time-field.tsx` | same |
| DateField | a date in words, and the month to choose from | `ui/date-field.tsx` | same |
| Overlay | see [Overlay](buttons-overlay.md) | `ui/sheet.tsx` | same |
| Toast | one line on the opposite paper, 46 high, with undo or one action. A failed sync stays until the person closes it | `ui/toast.tsx` | `ui/app-toast.tsx` |
| Skeleton | one shape that beats, for a part inside a ready page | `ui/skeleton.tsx` | same |
| ErrorState | one message and one way to try again. No code and no detail | `ui/error-state.tsx` | same |
| CapacityNotice | a limit in neutral words with one action, never red. Orbit rests when the AI is what is missing | `ui/capacity-notice.tsx` | same |
| Slider | one thumb of 24 in a target of 48 on a track of 4 | `ui/slider.tsx` | same |
| ProgressBar | a track of 4, orange while it goes on and fg-1 when it is complete | `ui/progress-bar.tsx` | same |
| BarChart | the values as bars. Each column is a target, and the arrows move between them | `ui/bar-chart.tsx` | same |
| DayCell | one day of the month: a circle with its number inside, and a ring that fills with the part that is done. Today has the accent | `dates/day-cell.tsx` | same |
| MonthGrid | the month in seven columns with no lines. The names of the days are not letters alone for a screen reader | `dates/month-grid.tsx` | same |
| EventRow | an event with its hour or "All day", its source, and one action | `dates/event-row.tsx` | same |
| HabitRow | a row of a list: the mark, the name 16/500, one line of facts, the check. A sub-habit is 16 further in for each level. A done one is quiet and struck out. The hover fills the whole row with `--bg-hover`, 12 past its content | `habits/habit-row.tsx` | same |
| Proposed | the look of a guess: fg-3 with an underline, until the person accepts it | `ui/proposed.tsx` | same |
