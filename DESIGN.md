> **At a glance** - the rules for each Orbit screen. They win over each generic design default.
> - **To do is an orbit, and to choose is a sentence.** The day turns round Orbit. A habit, a goal and a search are sentences, and each word that can change is a button.
> - **Open paper.** A screen has no card, no border and no background behind a row. Space and size set the order.
> - **Three papers:** near-black `#09090B`, light `#FAFAFA` and the orange `#C4530F` of a moment. The answers come up on the opposite paper.
> - **One orange that acts.** On a calm screen, solid orange is only the next step.
> - **Orbit lives on the screen**, in 3D, and it looks at the next press. Only Orbit and the objects bounce.
> - Semantic tokens only. No raw hex in the interface.
> - The landing page has its own rules: `### The landing page` in **Special surfaces**. They hold only there.
> - **Read `## Information architecture` first.** It says what each screen is for.

# Orbit Design System

**Authority note:** this DESIGN.md is authoritative over any generic or user-global design default. The emoji that a person chose for a habit is part of the language, and it overrides the global anti-emoji rule.

It is authoritative for `apps/web`, for `apps/mobile` on Android and iPhone, and for the `orbit-landing-page` mirror. A rule holds on each platform unless it names one. On the landing page, `### The landing page` wins over each other rule of this document.

**The drawings.** `design/canvas/app` holds the approved drawing of each screen, for a phone and for a window. They run in a browser, in both themes and both languages, and they follow each press:

| need | command |
|---|---|
| Open all the drawings | `node design/canvas/app/preview.mjs` |
| Take a picture of some of them | `node design/canvas/app/preview.mjs --shot <file.png> --ids today,habit` |

`design/canvas/README.md` maps each route to its drawings. `design/canvas/landing` holds the pictures of the landing page.

**Precedence, in this order:**

1. **`## Information architecture`** decides if a screen exists and what it is for.
2. **`## Bans`** outranks each drawing. A drawing that has a banned treatment is a defect: build without it.
3. **The drawing** decides how a screen looks, measures and behaves. When the drawing and the text below disagree, the text is the defect.

The people and the numbers in a drawing are examples. The app shows real data, or it shows nothing.

Look at the drawing of your screen before you read its section here.

## Surface files

Read the file of each surface that your change touches.

| file | read it for |
|---|---|
| [identity.md](design/spec/identity.md) | any visual change: the mascot, Orbit's states and the accent |
| [buttons-overlay.md](design/spec/buttons-overlay.md) | buttons, sheets and dialogs |
| [primitives-kit.md](design/spec/primitives-kit.md) | any new or changed primitive |
| [review.md](design/spec/review.md) | the working model, the three design tests and review judgment |

## Information architecture

Every other section says how a surface looks. **This one says what a surface is for**, and it wins
when the two disagree about whether a surface should exist at all.

### The logic every screen follows

Start from the job of the screen, never from its layout of today.

1. **To do is an orbit.** What a person does or sees turns round Orbit or round the object of the habit. The day is a dial: the habit in front is larger, shows its object and has the round button. The last 30 turns of a habit are 30 points in a circle. The month of Progresso is a sun with 30 rays.
2. **To choose is a sentence.** A habit, a goal, a search, a question of Orbit and the preferences are sentences. Each word that can change is a button in the accent. The word in change is an orange block that ends at its longest line. A word with two values changes in place. The sentence is complete and correct at each step: it holds only what the person already said, and it ends with a full stop. What is missing is one whole question below it. The first question of a flow has no sentence yet, so it is a title. Never show gray words for the next steps.
3. **The answer is on the desk.** Each choice comes up on the opposite paper: white in the dark theme, black in the light theme. On a phone the desk is at the bottom, near the thumb. In a window it is at the right. Each choice has a shape: a pill, or a tile with an icon. Loose words in a row are never the choices.
4. **No boxes.** A screen has no card, no border and no background behind a row. Space and size set the order. The one exception is the widget, which the system draws in a box.
5. **No hole in the middle.** On a phone the scene fills the upper part, and the words stand directly on their answer. A long sentence or a long list makes the scene smaller. Never put a title at the top and its button at the bottom with nothing between them.
6. **Small, with air.** A title is 32, a text is 15 to 17 and a note is 13. The side margin is 26. A row is at least 50 high. Two groups have 28 or 44 between them. Only a number of pride, such as the streak, is larger.
7. **One orange that acts.** On a calm screen, solid orange is only the next step: check, continue or approve. A moment uses the full orange paper.
8. **A proposal is a band.** A change that waits for a yes crosses the full width of the screen. The old value is struck out, the new value is large, and the two answers are below.
9. **A button has the size of its word.** It stands at the left. The second way is plain text on the same line. In the steps that create a habit, the next step is a round arrow at the right, 56 wide, and a tool such as "Suggest emoji" stands at the left of the same line. A screen reader says "Continue".
10. **The way round is four icons.** The bar has no word, no box and no color of its own. The create button is in the middle, and Orbit waits there when a list fills the screen. In a window, a side column holds the same four places, each with an icon and its word.
11. **The conversation is a chat.** The message of the person stands in a filled bubble at the right, as wide as its words and up to 85% of the column. Orbit answers at the left, on the paper, with no bubble. A request of more than 120 characters closes at four lines and has "Show all", so the answer stays in view.
12. **Orbit lives on the screen, one time.** Orbit is in the center, or it stands on the answer, and it looks at the next press. It stands on the top edge of each sheet. Two Orbits never play at the same time: the one in front plays, and the one behind it is away. It never covers a word. A tap on Orbit opens the conversation.
13. **The jump belongs to Orbit.** Only Orbit and the objects bounce. A text, a desk and a sheet come in straight, in less than half a second.
14. **A list is one straight column.** A list with no hour, such as Geral, has one habit on each line, and all the lines start at the same place. Only the day is a ring.
15. **A text names the thing.** Write "the list of today's habits", never "on Today". The name of a tab is only a label of the menu.
16. **A still picture works.** With reduced motion on, each scene shows its best frame. The widget is always still.

**A tap answers at once.** The motion never delays the action. No feature, setting, shortcut, route or menu name goes away because a drawing has no place for it: find a quiet place in the same logic.

**A window has its own layout with the same logic.** From 1024, the words are at the left. The scene is in the middle, and the answers are at the right. Never stretch the phone screen. The answers are one desk of the size of their content, never a panel of the full height. A way with no answer stands under the sentence. The `wide-*` drawings show it.

### The positioning, written as a test

`BRAND.md` states it: **Orbit is an AI that tracks habits, not a habit tracker with an AI.** Applied
to a screen, that sentence is this test, and it runs before any visual work on that screen:

> Delete the AI from the design. If a person can still start a routine, change one, understand one and
> restart after a miss in the same number of steps, the screen has failed the positioning.

**The inverse is also a failure, and it is the more common one.** Routing a fast, deterministic
action through the assistant to make the AI look central makes the product worse for the person it is
for. A design that fails either direction is wrong. Both tests are applied, never one.

### The AI is a layer with a front door, never a destination

Orbit is the front door. A tap on Orbit opens the conversation from each screen where a person can leave to talk. Inside a flow, a sheet or a confirmation, a tap on Orbit opens nothing.

The conversation has no tab. On a phone, Orbit stands in the scene or waits on the create button. In a window, the brand row at the top of the side column opens the conversation too. A long press on nothing, a drag or a floating bubble never opens it.

**The library of ideas** is a second view inside the conversation, with no route and no sheet. The tool `Browse ideas` (`Ver ideias`) opens it. Its back control and Android back return to the conversation first. The draft stays. A search looks in the current language. One line of words selects one category at a time. A complete idea sends once. An idea with an open word returns to the composer with that word selected. An existing draft stays, and the idea waits above the composer. A search with no result names the query and offers `Clear search` (`Limpar busca`).

### The shell

| width | the way round | the create button | the conversation |
|---|---|---|---|
| under 1024, and each phone | a bar with four icons: Hoje, Calendário, Progresso, Perfil | the round button in the middle of the bar | a tap on Orbit |
| 1024 and above | a side column with the same four, an icon and a word each | one accent line in the side column | the brand row of the side column, and a tap on Orbit |

**No drawer and no hamburger.** The four places keep their names, their order and their addresses.

**The bar.** Each icon is 24, inside a target of at least 48. The active one is `--fg-1` with one accent point below it. The others are `--fg-3`. The bar has no word, no line and no color of its own, and it stands on the paper of the screen. A screen reader hears the name. A long press shows the icon and the name large, and a lift hides it with no navigation. A keyboard focus shows the same large view above a font scale of 1.3. A tap on the active icon scrolls to the top, and on Calendário it scrolls the open calendar to the top.

**The bar hides** in five cases: while habits are selected, while the keyboard is open on a phone, on the goal page, on the habit page and under an invite or a share moment. The habit page and the goal page hold the message field in its place. The field has a line over it and no Orbit icon.

**The create button** is a round 44 in `--fg-1`, inside a target of 56 by 50. When Orbit has no other work on the screen, it stands there and the plus becomes small. The button comes with the page, never before it. The page and its bar appear together. The bar and its button stay when Today is empty or did not load.

**The side column** holds the brand row, the four places and `Criar hábito` in the accent. A free space follows, then the menu of the account and one line of tools: search, notices, theme and close. It can close to icons, and each icon then keeps its name for a pointer and a screen reader. It has the paper of the page and no line. Its words have a line height of 1.3, so no letter loses its lower part. The page takes all the other width.

**The top line** of a page is `TopBar`, 48 high. A page of the bar has its views as words at the left. A page that opens from another one has the back arrow at the left. At most two tools stand at the right, and the rest goes into one menu (`dots-vertical`). The bell stands at the right on Hoje, Calendário, Progresso and Perfil. It shows one point when something is new, and its name holds the number. The search icon opens the smart search, `/search`. It never filters the list of the page. The theme switch stands at the top of Perfil, in Preferências and in the side column. Below 1024 wide and on a phone, where no side column stands, it also stands in the menu of Hoje and in the menu of Calendário. On the web the whole page scrolls, and its top line stays fixed. On a small phone the top line is 44 high and stands 10 from the edge. Its words start on the margin of the page.

**The conversation** covers the whole screen on a phone. In a window it takes the page beside the side column. It opens over the page, and a close gives the page back with its selection and its scroll position. A link or a notice on the phone closes the conversation and shows its page. The way back from a sign in keeps the conversation. The compact web has no floating button for the conversation: a press on Orbit opens it.

**The composer** is one line of text over a thin rule, with attach and voice at the right, and send when there is text. It grows to 5 lines and then scrolls. While Orbit answers, send adds the message to the queue, and stop stays at hand. The habit page and the goal page have the same line in place of the bar.

**In the conversation**, `Paste` and `Clear message` are in the plus menu on both apps. The short ways over the field show only what fits. The placeholder has a short form (`What to do?`) for a narrow field. The groups of ideas wrap. The AI notice stays on the empty conversation, and the ways of the empty conversation leave while a first message is written. The limit of messages is a moment with `History` and no field. On a phone the text of a message of the person can be selected. In a window, an open question shows a large Orbit over it. The ideas, the AI notice and the messages share one column of 660.

**While Orbit answers**, three neutral points beat below the words of the person. They stop after five seconds and stay visible. The first word, step or block replaces them with no movement. A screen reader hears one announcement for each answer.

**A page that loads waits as one.** `PageSkeleton` has the shape of the page: day, list, month, sun, habit, settings, talk, words or plans. Each shape beats together, one line after the other, from the place of Orbit. The first load shows the skeleton until the app knows if the account has habits. The top line, the bar and the side column belong to the page, so they come with it and take no press while it loads. Never show a button beside a page that loads.

**A notice of the system** stands above the bar for a short time, in the opposite paper. It is an undo, a sync that failed or a version that is ready. It never covers the create button or the last row. A new version that waits is a sheet with Orbit.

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
| **Onboarding** | produce one real habit the person typed. Onboarding ends with the free Pro trial step, or the Orbit Pro paywall for an account not on a trial. Orbit leads it as a sentence flow. | not a tour, not a quiz, not a preference survey |
| **Upgrade** | more AI messages with Orbit | not a feature matrix |
| **Subscription** | understand the current plan and hand billing changes to its provider | not a shell destination or a billing back office |
| **Auth** | get in without friction | not a place to explain the product |
| **Wrapped** | close a period and feel it was worth it | not a report |

### Hoje habit views

Hoje has three views as words in its top line: Hoje, Todos and Geral. The chosen view persists in `activeView`.

- **Hoje is the dial.** The habits of the day stand on a ring round Orbit, in the order of the day, with the late ones first. A drag, a wheel, an arrow key or a tap brings a habit to the front. The one in front shows its object, its name at 24 (36 in a window, and 28 with at least 260 of room in a window from 1024 to 1439, so a name of 30 letters shows whole in 2 lines), one line of facts, the round orange button and its quiet actions. A tap on it opens the habit. A habit with sub-habits opens them on their own orbit, further out from Orbit than the orbit of the habit, and each one has its own check. Each level has its own orbit, and a line leaves each habit and goes to its sub-habits, so the level of each one shows at a glance. In front, the longest word of a name stays whole: the name gets smaller, down to 16, before a word breaks. On a phone the actions of a sub-habit in front stand below the round button. A sub-habit is a small point until it stands in front. There it shows its object, its emoji or its letter, as a habit does. A first step is a point in each place. A drag selects no text. Closed, it shows one small point for each sub-habit. The habit in front has at most 2 lines of title, the others 1. Its actions are icon buttons only (skip, reschedule, more): a face of 36, a target of 44, each with a name for a screen reader. The wheel follows the finger one to one, a release continues with the speed of the finger and stops on the nearest habit, and a fast flick passes several habits. A drag that starts on a check or a button turns the wheel after 8 px, and a tap still presses. A habit that is far from the front is not drawn, and a habit near the top or the bottom of the ring goes out of view before an edge cuts it. The group of the front habit (title, facts, buttons) never touches a neighbour, also at 360 by 640. A done habit is quiet and has a filled check. In a window, Orbit is large in the center of the ring. The whole ring shows in each window: a low window has a smaller ring, and Orbit gets smaller with it.
- **Hoje can be a list.** One icon button at the right end of the `Search habits` line changes Hoje between the dial and the list, at each width: the field gives up its room, and the date row stays. On the dial it shows `list` and is named `Show as list`. On the list it shows `planet` and is named `Show in orbit`. Its icon has the size and the color of the three dots, with a target of 44 on the web and 48 on a phone. A press changes the view in place: the day, the scroll and the open sub-habits stay, with no wait and no request. The choice persists on the device in `todayLayout`, also after a restart, a change of day and a press on the Hoje tab, and a new person starts on the dial. The button leaves during a selection and while the field has text. Todos and Geral have no button.
- **The list of Hoje** has the look of the selection: the search line, Orbit in the middle of a room of `clamp(96px, 22vh, 170px)` on the web (`22%` of the height, from 120 to 220, on a phone), then the rows with the round control in the place of the selection control, the emoji or the first letter, and the name with its line of facts. A sub-habit starts 16 further right. The round control logs the habit: full with a tick when done, a plus for a habit to avoid. The top line keeps the views, the date, the count and the three dots, and no desk opens. A press on the name opens the habit. The list holds the habits of the dial in the same order: the late ones first, and the done ones behind `Show completed`. A drag reorders them, and the dial then shows that order. On a phone a long press lifts the row for the drag. On every platform, each row with actions has one visible `More actions` button at the far right. The arrow to open sub-habits stands in its own target before the menu button. The menu offers the same actions as the dial. The button also shows on sub-habits, search matches and completed rows. Select mode hides the buttons and keeps their space. The row menu offers `Move earlier` and `Move later` when the list allows them. Open and close of all sub-habits act on the view that shows. The selection that opens from the list keeps each row in place in a window; on a phone the rows move only by the height of the date row. With the list chosen, a search keeps the look of the list.
- **The line of facts** stands below the name of each habit on the dial, in one row that never wraps. Its order is: late, the slip or the clean days, the time, the count of the checklist, the next date, the description. The next date shows for a habit to avoid and for a parent that is done. A fact with no room leaves the line whole, so no fact is cut. Only the description, which the person types, ends in an ellipsis. The name for a screen reader holds each fact, also the ones with no room.
- `Hoje` opens with its done habits behind `Show completed`, and the count of the day still counts them. `See today` on the finished day shows them.
- With no connection, `Add sub-habit` gives its reason below the dial, and only while that habit is in front.
- **Todos is a list** of the scheduled habits across dates, with the late ones first and then by date. **Geral is a list** of the habits with no day. In both, all the lines start at the same place. A done habit waits behind `Show completed`.
- The date stands below the views with an arrow at each side, and the count of the day at the right. Tomorrow shows its name in place of the count. In a window the date stands at the right of the line of the views. The arrows change the day in place. The form of the date is in **The date of a day**.
- **The filter field.** Each of the three views shows one line, `Search habits`, over its habits, also while the list loads and during a selection. It stands below the date, or below the views where there is no date. On Hoje the button of the list stands at its right end while the field is empty, and the field takes the whole line once it has text. It filters the open view in place by the text that the person types, and it moves nothing else. A clear control shows only when there is text. A filter with no result names the query and offers `Clear search`. A change of view or of day clears the field.
- The menu of the list holds the selection of many habits, the filter by repeat, open and close of all sub-habits, the refresh, `Show completed` and, below 1024 wide and on a phone, the theme. The menu of a habit on the dial and on the list of Hoje has `Move earlier` and `Move later`, and Geral has a drag. Todos follows the dates.
- **The selection** replaces the top line with its count, and its actions stand at the bottom on a desk that reaches the bottom edge of a phone. On Hoje it lists only the habits that are still open. Todos and Geral keep each habit. Skip opens a sheet with two choices: the next occurrence or a chosen future day. After an action the selection stays open with nothing selected, so that the person can act on more habits. It closes with its close control, or when no other habit is left. With nothing selected its actions are disabled, and with nothing to select the menu disables `Select`.
- **Reschedule** opens the plan of Orbit for a late habit. For another open habit it opens the sheet "Reschedule to when?" with Tomorrow (the day after the open day, by its date on a later day) and Pick a day. A choice moves only that turn, with its sub-habits of the day, and the notice gives Undo. The repeat never changes: a person changes it with Edit. A habit with no day, a done habit and a day that is read-only have no reschedule.
- The menu of a habit row opens with a long press of a finger, on a phone and on the web. On the web it also opens with the right button or the keyboard. A screen reader has a named action for each row with no `More` button.
- A skip hides the habit in the frame of the press.
- **Skip of a habit with open sub-habits asks first.** One sheet, `What do you want to skip?`, serves the dial, the list, the page of a habit and the search. Its rows are: `Skip all`, with the name of the habit and the count of its sub-habits below, `Only {name}`, and `Choose sub-habits`. The third row changes the sheet to a list of all levels, 28 further right for each level, with nothing chosen. A press on a line also takes the lines inside it. The main button says how many habits it skips. A chosen habit leaves the day only when no open sub-habit stays inside it. One toast takes the whole choice back. A habit with no open sub-habit skips at once.
- An empty day, a day with everything done, a return after days away and the first setup each have their own drawing. The page of a return shows once for each return. For a person on Pro with at least 3 late items, it counts what stayed behind and has one main button, `Reorganize`. A press opens the conversation with the plan ready, and nothing changes before the yes. `Create habit` stands under an empty day and an empty month, and offline shows the reason.
- The finished day is one moment with the ways `See progress` and `See today`.
- The page of a person who comes back shows one open habit with its check. A press on the check logs the habit and opens the day.
- Todos and Geral act on the current account day. A habit that a person creates in Geral starts with no day.

### The first steps

Onboarding introduces Orbit and builds the first habit as one sentence (what, when and reminder), then finishes with the day and the Pro step. The invite screen comes first when the address has a valid `?ref=`. The first time step starts at 8:00. The moment of creating shows only after 350 ms. The page after the first habit has one line and tells the person to tap the circle. The first steps join the dial as moons after the habits, and a first step that is done shows its mark on Hoje. An account with no habit has no dial, so its empty page shows the first steps as rows, and Todos and Geral show the same rows after their habits. The rows have a title, the count (`1 of 3 done`, then `You're all set.`) and a close control. An open row takes the person to its step. A trial, a filter and a selection show no rows. The guide rows are Habits, Calendar, Orbit, Connect, Rewards, Goals, Reminders and Widget.

The login has the Google pill and the Apple pill in one shape and one width, and the Google pill keeps its line. The providers leave while the keyboard is open. An expired code is announced. The first question has no microphone, because its API needs a sign in.

### Perfil settings navigation

Perfil opens with the name and the plan as the title, and the messages of the week as one line on which Orbit walks. Four large rows follow: Conta, Preferências, Orbit and Notificações. The rest are small rows in two columns where each label fits on one line, else in one column: Orbit Wrapped, share, invite, widget, calendar sync, help, about and sign out. In a window the rows stand at the right on each of these pages, in a column of 400, in the middle of the height. The title of the page is at the left. A moment that a row opens stands in one column beside the rows.

- **Conta** has the name, data export, usage analytics, fresh start and account deletion, in this order. Its title is `Account`, with no name. The export opens a moment page. The deletion is last and keeps its red word. It is one moment, with its four steps as a numbered list, and it asks for a code.
- **Preferências is a sentence.** The person changes the language, the clock, the first day of the week, the time zone, the theme and what Hoje shows. Each one is a word of that sentence. The time zones are city names with the present time.
- **Orbit** has what the AI can do, the connections (Google Calendar, Notion), the keys and MCP. A new key is a flow with one question for each page, and a key row shows `Created: <date>`. The control for `Claude Web` and `Claude Code` keeps those product names.
- **Notificações** has this device, the product emails and the note that a reminder lives in its habit.

Each setting has one home. A row of Perfil has no icon and no line below it that repeats its title.

### Calendário

Calendário shows the month and the agenda of the day. Each day of the month is a circle of one size with its number inside: a whole ring for a full day, an arc for a part, a thin gray ring for a day with nothing done, and only the gray number for a day with no habits or a day to come. Today is the orange circle with a white number, and the chosen day has a ring outside its circle with a gap of 2. Orbit stands on the top of the circle of today and covers no number. The row of the period opens the month picker, a full page with `Show day`. The titles show only day numbers inside one month. The range of dates starts with the last 14 days, and a row with no set time stays in the agenda. The switch for recurring habits is in the options menu, with the theme below 1024 wide. On a compact width the figures of the range stand under the list. In a window the side column shows the chosen day. The import of Google Calendar is full screens in place of the calendar, and the `Calendars` row shows only when Google is connected. The import page keeps 96 of sky over its title, and its `Import` button stands above the bar at each scroll position. The age of the sync reads `5 minutes ago`. A calendar that is read with no network says that it needs a connection.

### Progresso overview and detail navigation

Progresso opens with the last 30 days as a sun of 30 rays round Orbit. The length of a ray is the part of that day that is done. A press on a ray says that day in the title. The title is the answer: the active days of the 30. Two facts stand below it, the completion rate and the best weekday. The most consistent habit and the habits to avoid follow as rows. The ring opens the activity calendar in a sheet.

Three large rows open the details, each with its own address and a back arrow:

- **Sequência** (`/progress/streak`): the number of days is the largest thing on the screen, on the orange paper. The bar and the side column take that paper too. The days of the week, the freezes, the record and the tier follow. A streak that can come back offers the repair as one question.
- **Metas** (`/progress/goals`): each goal is a way to walk, and Orbit stands where the person is, at least 6% inside the line. A goal has its own page (`/progress/goals/[id]`), and a goal and a habit open each other over that page. The goal flow asks what, amount, deadline, track, habits and summary, in this order. An empty target reads 0. A goal page has at most 12 bars. In a window the title and the list use the whole main column.
- **Conquistas** (`/progress/achievements`): the level with its line, and then the achievements. Each achievement has its own icon and ink. In a window the level and the medals stand at the left, and the open ones stand at the right with their own scroll.

A detail that loads or fails never blocks the overview. Each empty and locked state stays with the subject that it explains. The title never counts misses. A celebration has `Share` and `Close`, and `Share` opens the progress card.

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

**Orbit shows that it has something to say with its look.** It stands beside the line and looks at it. The line shows only when there is something to say. It shows one item, in this order: an unread check-in, a word for a person who comes back, or the summary of the day when the account can receive it.

On Hoje the line stands under the dial, above the bar, in the margin of the page, in one to two lines of 15 in `--fg-3`. A screen reader reads it as a summary. While the summary loads, a skeleton keeps the room of the line, so the habit in front never moves when the sentence arrives. When there is nothing to say, the line takes no room.

The whole line is the press. It opens the conversation with the full text as the first message of Orbit, and with one action. The action goes through the normal conversation and preview. An item that ended keeps its text, and its action says why it is closed. Offline or at the message limit, the line stays and the action gives the reason.

A push is a pointer. The same content is in the app, so a person who refuses the push permission loses nothing. The switch in Notificações controls only the push.

**The line replaces itself.** It has no dismiss control, and it never stays after its action. When there is nothing to say, the line is absent and the page closes up. The periodic recap arrives here, on its own rhythm, and it has no menu entry.

### Generative blocks

**The answer of Orbit stands on the paper.** The words of the person stand in a bubble at the right. The words of Orbit follow at the left, at 17. A block has no bubble, no box and no frame: it is rows, facts, a band or a drawing in the same column as the text.

**A block does something.** A list logs in place, a row opens its record, a question takes an answer, and a proposal waits for a yes.

**Never a block of text.** One sentence stands over a proposal and gives its result (`Your 19 items become 7.`), and the proposal says the rest. A paragraph has at most two short sentences, and three or more items are a list.

**Answer composition.** The model chooses the length, the order and the blocks for each request. The API checks each block, and it never adds, removes or reorders an answer. Text comes before the first block. Most answers have no block or one block. A client skips a kind of block that it does not know and keeps the rest. A sole answer that it cannot read shows one localized line.

| block | what it shows and does |
|---|---|
| preview | what Orbit will change, as a band. A change shows the old value struck out and the new value large. A new name is a line of its own, before the other changes of the item. Many changes are rows, each with its own edit. One yes for all, and one no |
| question | one to ten questions, each as a title with its answers as pills. Send checks each one and puts the focus on the first that is empty. No answer is chosen before the person chooses |
| choice, pick list | two to four answers, or a list to select from. A list leads to a preview, and nothing is written before the yes |
| habit list, day summary | the rows of the app with their live check. At most 20 rows, then the count and the way to the list |
| habit ranking | the rank, the name, the count and the dates of the period. `Show more` adds the next page |
| calendar | the events with their hour, and the way to bring one into Orbit |
| goal list | each goal with its line and its linked habits |
| streak | the last days, the freezes and the way to Sequência |
| level and achievements | the level with its line, and the achievements that the question asked for |
| metrics, period total, period comparison | at most three facts with their dates, and the way to Progresso or to the habit |
| chart | 2 to 60 values as bars, a line or a donut. Each bar with the highest value of the whole chart has the accent, and the other bars are `--fg-1`. Bars with short labels, such as the days of a week, stand side by side, and rows below them give each name with its value. Long names and a value below zero make rows only, each with its name and its value above its bar. A donut with more than 8 parts, a negative value or an empty total shows as bars. A screen reader gets one sentence and then the rows |
| recap | the figures and the dates first. `Show more` opens the text |
| code | text that a person can select, with one copy control |

Rules for all of them:

1. **The live record decides.** A row reads the state of the app now. The snapshot of the answer never decides if a habit is done. Selection and open rows are local, and they never go back as data.
2. **The client holds back the payload of a write** until the person approves. No prompt can go past that.
3. **One preview, an edit for each item, one yes.** At most one preview for each answer, after the text that explains it. A row that cannot come back is marked. A partial failure shows a sign on each row. The preview never closes itself.
4. **The answer arrives live.** The words show while the model writes them, and each block shows whole at its place. The reading position stays. Words that the person already saw never enter again.
5. **An old block says so.** When the record is newer than the block, one line says it and offers a refresh. The refresh asks for the same dates and the same scope. The saved figures stay in place while it runs or when it fails.
6. **Announcements belong to the block.** The list of messages is an ARIA feed. Each block has its own polite live region.
7. **A question closes.** An answer, a later message or its close control ends it, and one quiet line names what the person chose. An error keeps the selection. Offline and at the message limit, Send says why it waits. A retry of the same answer spends no second message.

At most two follow-ups stand at the end of the answer, as plain words in one line. An answer with a question or a preview has none. The steps of a tool show while they run, and then they close into one line.

A proactive message opens with the same blocks. A figure comes only from the data that the block holds. A percentage without a base is left out.

### The proposed state

**A value that the machine guessed looks different from a value that the person said**, until the person accepts or changes it.

- **A change to something that exists is a band.** It crosses the full width in orange. The old value is struck out, the new value is large, and the two answers are below. The word of the yes repeats the change.
- **A change that puts items into groups shows the whole group.** Each level is 24 further right. An item that moves or changes is a row, once, at its new place. An item that was there already is a quiet line below `Already here`, with no control. A task that no group takes is a quiet line at the end, below `Stay as they are`.
- **A guess inside a sentence is an offer**: the word is `--fg-3` with an underline. One press takes it, and then it is a normal word.
- A guess in a form or a list is `--fg-3`. It becomes normal text at the moment that the person accepts or edits it.

Orbit never writes a proposal before the yes.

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

To create and to edit are the sentence flow below. The draft survives each step. A late answer of Orbit never overwrites a word that the person chose.

### The sentence flow

A screen that asks for more than one decision is a sentence flow. It asks one question at a time.

1. **The top** has the back arrow at the left, one point for each step in the middle and the close control at the right. The first step has no back arrow. The points have the accessible name `Passo {position} de {total}`.
2. **The first question is a title**, because no sentence exists yet. Orbit is large in the sky. The object of a new habit fills the free place over the sentence at each width.
3. **Each later step shows the sentence** with what the person already said. The question of now stands below it in the accent. The words stand directly on the desk.
4. **The desk** has the quick answers as pills, and one free way: the person writes it, or uses the picker for that value. A quick answer answers and moves on with one press. A choice of many has one main button.
5. **Steps with a known answer are skipped.** The phone reads the first phrase with no network. A guess of Orbit is an offer: the step still shows, with the guess in place, and one press keeps it. A press on Continue never waits for Orbit.
6. **The last step is the whole sentence.** It shows each value, read or chosen, as a word. A press on a word puts its answers on the desk and stays on the screen. The main button saves.
7. **The kind is a result, not a question.** A repetition makes a habit. A date, or no date, makes a task. The sentence says it first. Raw schedule names never show.
8. **The other fields** (sub-habits, checklist, reminders, tags, goal, end date, description, a habit to avoid) are one press away from the last step, each as a question. They are one grid of tiles, three in a row, each with an icon and one or two words. A check mark shows a tile that has an answer. The sentence never lists the empty fields. No field of the full form is lost.
9. **Edit opens on the whole sentence.** The person changes one word and saves. A change of a habit always uses this guided flow, and its page has a back arrow.
10. **Back keeps each answer.** A close with answers asks what to do with them. A tag name that is typed and not added counts as an answer. A typed checklist item asks before `Continue` drops it.
11. **A save ends in a moment** with a sentence that matches the saved record, the way to the place that it names, and the way to start another.
12. **A step with no word in the sentence shows its question.**
13. **The focus goes to the question** when a step changes, on the web. The phone keeps the word in change in view while the keyboard is open.
14. **One stepper takes typing** for an amount.

A keyboard makes the sky smaller first. The question, its field and the main button stay visible at 360 by 640. Orbit leaves a question screen when its room is under 44. A starter object steps away while the keyboard is open on a small phone.

**A word of a sentence** has a box as high as its line. On a phone its hit area is 44. A day box of the repeat step is 44 wide, and so is a day step of Hoje. The words of a view control stand 16 apart, and 14 when the row is short. In a window the sentence is in the middle, the desk is at the right, Enter continues, Escape leaves and the arrows move between the answers.

**Dates and time.** The phone reads a date in the words of the person first, and that spends no message. Words that it cannot read go to Orbit when the person is online and has messages. The result goes into the picker, and the person can change it. A manual choice always wins over a late answer. Offline, the picker stays.

**Repetition.** Words such as "every Monday", "3 times a week" or "todo dia" choose the days with no network, in both languages. A weekday with no repetition word is the next one in the calendar of the account. A repetition word on a task keeps the task and offers `To repeat, choose Habit.` / `Para repetir, escolha Hábito.`

A task has no repetition. A task with no date lives in Geral and ends when it is done. A sub-habit takes its limits from its parent.

### Habit detail and controlled editing

The page of a habit shows its last 30 turns as points in a circle, round the object, the emoji or the letter of the habit. One turn is one period of the repeat: a day, a chosen day, a week, a month, a year, or a block of them. The newest turn stands at the top. A missed turn is a small pale point, and a turn before the start of the habit has no point. While one of these turns has no point, a quiet line of 2 closes the circle, so that a new habit still shows a circle. The name is the title, and the schedule is one line below it. The round of today, the streak, the record and the rate follow. The rate shows a dash, and never 0%, while the habit has no closed turn. Sub-habits, the checklist, the description, reminders, goals and the history are rows below. In a window the circle and the words stand side by side in one group of at most 1152, in the middle of the free room, and the object in the circle is 120. The name shows in the top bar after its title went under the bar. The circle keeps room for the larger point of today.

- One pencil opens the sentence of the habit. The name and the emoji have no second edit control.
- The main button logs the habit. A habit to avoid logs a slip, and the word says so.
- The description is whole, selectable and keeps its line breaks. Checklist items wrap.
- A habit with no day never offers Skip.
- The message field at the bottom talks about this habit.
- The three dots menu holds `Pause this week`, `Rename` and `Review`.
- `Use reminder time` opens the log time sheet. The start date stays in the repeat step.
- A habit with sub-habits shows its figures and its history under the list of sub-habits.
- A `None` row opens the editor on that field.
- A habit or a goal that no longer exists opens a page that says so. The page has the way `See today`, no message field and no retries.
- In a window the name is 56, 600, with -0.045em.

**Save.** The draft stays on the phone until Save. Save sends one update with only what the person changed. A relation that did not load is never sent. While a save runs, the button keeps its word and a second press does nothing. An error keeps the draft and shows the reason. When the app does not know if the save worked, it says so and reads the habit again. Offline on a phone, the change waits in the queue and the screen says it.

A new tag, a template and a goal that the person creates from this flow are their own records. A cancel of the habit does not delete them.

### Surfaces that no longer exist

To design one of these is the defect, not the omission.

- **The `/insights` route.** Its figures are in **Progresso**.
- **The narrow conversation beside a page.** In a window it takes the page.
- **The empty, locked and no-data screens of the recap.** The recap is an event.
- **A celebration for each habit.** A moment of the full paper belongs to a streak milestone, a goal that ends, a new level, a day with everything done and a return. A normal check answers in place, and Orbit jumps. The first check that adds a day to the streak shows the new number once a day, and it closes itself.
- **The separate tour and push prompt.** One system.
- **A create-goal entry in navigation.** A goal starts from Metas, from a habit, or in the conversation.
- **The social layer, the colour-scheme picker and AI memory**.
- **The persistent reminder** of Android with the streak and the progress of the day.

## Tokens

Canonical CSS lives in `apps/web/app/globals.css`; the mobile equivalent is `createTokensV2` in `apps/mobile/lib/theme.ts`; shared ramp data in `packages/shared/src/theme/`.

**OKLCH is the derivation space. Hex and `rgba()` are the authored notation.** Derive every value in OKLCH, then write the resolved hex or `rgba()` into the token source. Never author an `oklch()` literal in a shared token or a mobile style: `@react-native/normalize-colors` parses `hex`, `rgb`, `rgba`, `hsl`, `hsla` and `hwb`, and has **no `oklch` branch**, so an `oklch()` token is a runtime failure on Android and breaks the parity contract.

**A token carrying alpha cannot be contrast-checked on its own.** Its rendered value depends on what sits behind it. Every alpha token below therefore records the hex it resolves to over the canvas, and any surface that can sit over arbitrary content is authored **opaque**.

### Type

- Two families show in the app: **Space Grotesk** (`--font-display`) for a title, a sentence, a view and a number, and **Geist Sans** (`--font-sans`) for all the other text. **Geist Mono** (`--font-mono`) is only for a code or a key that a person copies.
- Weights: Space Grotesk 500 and 600, Geist Sans 400, 500 and 600, Geist Mono 500. Another weight is a bug.
- A title has at most two lines. The second line takes the accent. When a line does not fit, the title gets smaller, down to 24, and never breaks a word.
- **Nothing is smaller than 12.** A text that a person reads is 13 or more. An input is 16 or more.
- Emphasis inside a role is one weight step up, never a size change.
- A large Space Grotesk text has negative tracking: -0.035em to -0.07em. A body text has none.
- A text of three lines or more has a line height of at least 1.4.
- `font-synthesis: none` on the root. Font smoothing is set once on the root. Web only.
- A feature of the font goes through its own CSS property: `font-variant-numeric: tabular-nums`, never `font-feature-settings`.

**There is no serif and no uppercase label.**

### Spacing (base 4)

**The scale is these ten values and nothing else**, outside the parts of the kit:

```
0  4  8  12  16  24  32  48  64  96
```

**The gap between two groups is at least 2x the gap inside a group.** Equal gaps everywhere show that nobody decided.

`packages/shared/src/theme/spacing.json` owns the scale and its roles. Both platforms read `SPACING` and `PADDING` from `@orbit/shared/theme`, and the generated `spacing.css` gives them to the web. Make it again with `npm run spacing:generate -w @orbit/eslint-rules`. `spacing:check` and `local/spacing-scale` refuse a value outside the scale.

| role | value |
|---|---|
| side margin of a screen | 26 on a phone, 22 on a phone under 375 wide or 700 high, 40 from 1024 (`SCREEN_MARGIN`, `--screen-margin`) |
| height of a row | at least 50, and 54 to 58 for a large row or a habit |
| between two groups of a page | 28 or 44 |
| between two pills or two tiles of a choice | 8 |
| height of a pill, a large pill and a tile | 44, 56 and 76 (66 on a small phone) |
| between two controls with a fill | 12 |
| around a control with no fill | 24 |
| top and bottom of a desk | 24 and 38 |
| corner of a desk and of a sheet | 30 at the top (`DESK_RADIUS`). A card in the center of a window has 36 on the four corners |

The dimensions of a part of the kit (`apps/web/app/kit.css` and `apps/mobile/components/kit`) come from the drawing. The scale governs each other layout.

**What the scale governs:** `margin`, `padding`, `gap` and the positional insets, in a Tailwind utility, an inline style and a React Native style. It does not govern `width` and `height`.

Use a flex or grid container with `gap-*`. **Never `space-x-*` / `space-y-*`, and never a margin between siblings.**

**The named exemptions, these four and nothing else:**

| name | what it covers | why |
|---|---|---|
| `pill-button-geometry` | the size table in `packages/shared/src/theme/button.ts` | The inside of one part, as shared data |
| `kit-geometry` | the style files of the kit and of the conversation, listed in `eslint-rules/_spacing-contract.cjs` | The inside of a part comes from its drawing |
| `hairline-inset` | `±1` on a positional inset only | A line of 1px is a fact of the screen |
| `explicit-allow` | values passed to the `allow` option of the rule | A new one is a change of the lint config |

**Units: px everywhere, for parity.** React Native has no `rem`. On web, a media query and the `max-width` of a text may use `rem`, so both follow the text size of the reader.

### Dark mode (the primary theme, byte-exact)

```
--bg              #09090B                     /* the paper. White on it 19.90:1 */
--bg-elev         #1B1B1F                     /* the skeleton, a round control of the desk, a pressed row */
--bg-elev-2       #2A2A2F                     /* the empty part of a track, a day with nothing done */
--bg-well         #1B1B1F                     /* a code block and a picture that loads */
--bg-hover        rgba(250,250,250,0.13)      /* the hover of a round control -> #28282A */
--bg-hover-opaque rgba(250,250,250,0.13)      /* the same over a control that has a fill */
--hairline-strong rgba(255,255,255,0.16)      /* the rule below a field and above the composer */
--border-control  #77777D                     /* the edge of a control that needs one: at least 3:1 */
--fg-1 #F4F4F6   --fg-2 #C2C2C7   --fg-3 #929298   --fg-4 #77777D
--title           #F4F4F6                     /* the first line of a large title */
--track-empty     #8B8B90                     /* an empty check, an off switch, the ring of the day */
--primary         #C4530F                     /* a fill and a shape. White on it 4.57:1 */
--primary-soft    #ED773E                     /* accent words, points and lines */
--primary-text    #ED773E                     /* accent text under 20 */
--primary-pressed #A24716
--primary-hover   #B74E12                     /* it darkens, so white on it stays readable */
--primary-rgb     196,83,15
--primary-dim     #261611                     /* the fill at 18% over the paper */
--fg-on-primary   #FFFFFF
--status-done     var(--fg-1)                 /* done is neutral */
--status-empty    var(--track-empty)
--status-frozen   var(--fg-2)
--status-overdue  #ED773E
--status-bad      #FF8A80
--status-bad-text #FF8A80
--fg-on-bad       #09090B      --fg-on-overdue #09090B
--selection-bg    the fill at alpha 0.32
--scrim           rgba(9,9,11,0.6)
```

### Light mode (MANDATORY, ships with every surface)

```
--bg #FAFAFA · --bg-elev #EDEDF0 · --bg-elev-2 #DEDEE3 · --bg-well #EDEDF0
--bg-hover rgba(9,9,11,0.11) · --bg-hover-opaque rgba(9,9,11,0.11)
--hairline-strong rgba(9,9,11,0.16) · --border-control #85858B
--fg-1 #1A1A1D · --fg-2 #424247 · --fg-3 #66666C · --fg-4 #85858B · --title #1A1A1D
--track-empty    #7E7E84
--primary        #C4530F   /* the same fill in both themes, with white on it */
--primary-soft   #C15109   /* accent words of 20 or more, points and lines. 4.52:1 */
--primary-text   #9C3F09   /* accent text under 20. 6.43:1 on the paper and 5.74:1 on --bg-elev */
--primary-dim    #F4DDD3
--fg-on-primary  #FFFFFF
--status-overdue #C4530F · --status-bad #B3261E · --status-bad-text #A8231B
--fg-on-bad #FFFFFF · --fg-on-overdue #FFFFFF
--selection-bg   the fill at alpha 0.18
--scrim          rgba(9,9,11,0.32)
```

A text that says "late" takes `#9C3F09`, the same as `--primary-text`.

### The orange paper

A moment uses the full orange paper: a streak, a goal that ends, the end of the trial, the plans, a return, and the band of a change that waits for a yes. One moment has one idea.

| part | value |
|---|---|
| paper | `#C4530F` |
| first line of the title | ink `#33150A` |
| second line, text and points | `#FFFFFF` |
| main button | `#FFFFFF` with ink `#33150A` |
| a track or a day with nothing | `#A9450A` |

The ink on the orange paper measures 3.67:1, so it is only for a title of 24 or more. Each other text is white, at 4.57:1. The orange paper reaches under the side column and under the notices at the bottom.

### The papers

`Paper` changes the paper of a part: `page` is the theme of the person, `flip` is the opposite, and `moment` is the orange one. Each token takes the value of its paper, so a part never asks which theme is on. The desk, a sheet, a menu and a notice stand on `flip`. On the orange paper, `flip` is the light one.

### Measured contrast

Text needs 4.5:1. A graphic, a line of a control and a text of 24 or more need 3:1. The columns are the paper, `--bg-elev`, `--bg-elev-2` and the hover of a control.

| paper | token | paper | elev | elev-2 | hover |
|---|---|---:|---:|---:|---:|
| dark | `--fg-1` | 18.11 | 15.63 | 13.00 | 13.40 |
| dark | `--fg-2` | 11.21 | 9.68 | 8.05 | 8.29 |
| dark | `--fg-3` | 6.43 | 5.55 | 4.61 | 4.76 |
| dark | `--track-empty` | 5.87 | 5.06 | 4.21 | 4.34 |
| dark | `--primary-soft` | 6.92 | 5.98 | 4.97 | 5.12 |
| dark | `--primary-text` | 6.92 | 5.98 | 4.97 | 5.12 |
| dark | `--status-overdue-text` | 6.92 | 5.98 | 4.97 | 5.12 |
| dark | `--status-bad-text` | 8.72 | 7.52 | 6.25 | 6.45 |
| dark | `--primary` | 4.35 | 3.75 | 3.12 | 3.22 |
| light | `--fg-1` | 16.64 | 14.86 | 12.95 | 13.04 |
| light | `--fg-2` | 9.57 | 8.55 | 7.45 | 7.50 |
| light | `--fg-3` | 5.46 | 4.88 | 4.25 | 4.28 |
| light | `--track-empty` | 3.87 | 3.45 | 3.01 | 3.03 |
| light | `--primary-soft` | 4.52 | 4.04 | 3.52 | 3.54 |
| light | `--primary-text` | 6.43 | 5.74 | 5.01 | 5.04 |
| light | `--status-overdue-text` | 6.43 | 5.74 | 5.01 | 5.04 |
| light | `--status-bad-text` | 6.89 | 6.15 | 5.36 | 5.40 |
| light | `--primary` | 4.38 | 3.91 | 3.41 | 3.43 |

- Light `--fg-3` is a text only on the paper and on `--bg-elev`. On a hover it becomes `--fg-2`.
- Light `--primary-soft` is only for a word of 20 or more and for a shape. A smaller word takes `--primary-text`.
- `--primary` is never a text on the paper. It is a fill and a shape.
- `--track-empty` is a graphic. It is not a text of the page.
- Words take `--status-bad-text`. A shape, a rule and an icon take `--status-bad`.
- Red is only for what deletes and for an error. A late habit is orange and says it with a word.
- A limit is not an error. It is neutral.

**One switching mechanism.** A class (or the mode value on the phone) is the switch, and `prefers-color-scheme` only sets the first value.

### Derivation rules

1. Derive a color in OKLCH and write its hex. To fix a contrast, move only the L channel, and measure again.
2. A surface that can stand over other content is opaque.
3. The neutrals have almost no hue, so a change of the accent does not change them.
4. Done is neutral. It never takes the accent.
5. An accent tint comes from `--primary-rgb` (web) and `tintFromPrimary()` (mobile).
6. **`color-scheme: light dark` is declared on the web document root**, with a matching `theme-color`. Web only.
7. **`prefers-contrast: more` is a token layer, not a third theme.** It gives each control a defined edge and widens each foreground gap. Measure again after it.
8. **A theme change has no transition of single colors.** The page fades once, or it changes at once with reduced motion.

### Shape, shadow, motion, icons

- A round control, a check and a point are circles. A main button is a pill. The word in change has a radius of 11. A desk and a sheet have 30 at the top. A picture that loads and a code block have 8 or 12.
- **A pill means that you can press it.** A static word never has one.
- **The icon of the app and of the stores takes its radius from the platform.** Windows applies no mask, so its icon holds its tile and its radius in `icon.ico`: see `windowsIconLayers` in `tools/generate-brand-assets.mjs`.
- **The app icon is Orbit on the flat `#09090B` paper, with the accent moon.** The ring shows on both sides of the planet, and it is never cut. From 16 to 32 the icon is the small still face.
- No shadow in the interface. Only a 3D scene has a soft shadow below Orbit and the objects, and only when they stand on something.
- Motion: see **Motion**.

#### Icons

- **Tabler**, always through the per-platform barrel `@/components/ui/icons`. Never a direct `@tabler/*` or `lucide-*` import.
- **The sizes are 16, 20 and 24.** Orbit, an object and an emoji are pictures, and they scale freely.
- The stroke follows the weight of the text beside it: 1.5 to 2 beside a normal text, 2.5 or more inside a button.
- An icon uses `currentColor`. Outline is the default. Fill marks the active state.
- Under RTL, flip only the glyphs that show a direction.
- An icon alone needs a name for a screen reader, and a tooltip on web.
- Targets: see **Accessibility**.

## Type roles

Use the roles (`typeRoles`, `.t-*`) or a part of the kit, never a raw size.

| Role | Family | Size/Weight | Line-height | Tracking | Colour |
|---|---|---|---|---|---|
| hero | Space Grotesk | 60/600 | 1.04 | -0.05em | fg-1 |
| display, num-xl | Space Grotesk | 44/600 | 1.08 and 1 | -0.045em and -0.05em | fg-1 |
| h1 | Space Grotesk | 32/600 | 1.08 | -0.045em | title, and the accent for the second line |
| **sentence** | Space Grotesk | 27/500 | 44px | -0.035em | fg-1, and the accent for each word that can change |
| habit in front | Space Grotesk | 24/600 (36 in a window, 28 from 1024 to 1439) | 1.1 | -0.035em | fg-1 |
| h2, views, large row | Space Grotesk | 22/600 | 1.15 | -0.035em | fg-1 |
| section title | Space Grotesk | 17/600 | 1.25 | -0.02em | fg-1 |
| row | Geist Sans | 16/500 | 1.28 | -0.01em | fg-1 |
| answer of a desk | Geist Sans | 17/500 | 1.3 | 0 | fg-3, and fg-1 with an accent point when chosen |
| body, lead | Geist Sans | 16/400 | 1.45 | 0 | fg-1, fg-2 |
| value, quiet word | Geist Sans | 15/400 | 1.4 | 0 | fg-2 |
| secondary | Geist Sans | 14/400 | 1.45 | 0 | fg-2 |
| meta, note | Geist Sans | 13/400 | 1.45 | tabular | fg-3 |

- On a phone of 360 by 640 the sentence is 23 on a line of 40. A sentence with many words is 20 on a line of 37.
- In a window from 1024 the h1 is up to 44.
- A badge is Geist Sans 500 at 12. Each drawn letter size has one name in the kit.
- A number of pride has its own size: a streak is up to 132, a fact is 24.
- A component uses a size of this table. Only `kit.css` and `kitType` hold another drawn size, such as the emoji of the dial.
- **A visual role is not a semantic level.** One `h1` for each screen, and no level is skipped. A step of a flow has its sentence or its question as the `h1`.
- **Tabular numbers on each value that changes.**
- **Text stays selectable.** `user-select: none` is only for a surface that a person drags.

### Measure and wrapping

- **A text keeps a measure of 45 to 75 characters.** It never spans a window.
- `text-wrap: balance` on titles, `text-wrap: pretty` on text. **Never break a text by hand with `<br>`.** A title marks its second line with `|` in its string.
- **A title of the app has at most two lines**, in both languages, at each width from 360. It gets smaller before it breaks. A sentence flow has as many lines as it needs, and the scene gets smaller for it.
- **A label never breaks inside a word.** A label that does not fit is a defect of the text or of the layout.
- **A text that a person typed gets the full width first**: a habit, an event, an email. It wraps between words to two lines and then ends in an ellipsis. A long word with no space stays on its line and ends in an ellipsis. The full text is one press away and in the name for a screen reader. The page of a habit shows the whole name.
- **Text starts at the left edge.** The parts that stand in the middle are the month, a number round Orbit and the caption of a scene.
- An underline takes its metrics from the font. The words of a sentence have an underline of 2 with an offset of 6.

## Layout & spacing

- **A screen has one job.** Name it before you build. What does the person lose if this part goes away? Nothing means that it goes into the menu or into its own page.
- **On a phone** the scene fills the upper part, and the words stand on their answer, near the thumb. **In a window** the words are at the left, the scene is in the middle and the answers are at the right.
- **Group with space and size**, never with a box, a fill or a line. The only lines are the rule below a field, the rule above the composer, a track and the ring of the day.
- **Row heights are minimum heights.** Rows grow with the text size. Each screen works at 200% text with nothing cut and nothing on top of another part.
- **One focal element for each screen.** It wins by size and by space. Orbit moves with it, never against it.
- **At a decision, show 4 options or fewer.** More options scroll in one line, or go into a menu.
- **What closes comes back the same.** A sheet, a menu and a page that close keep the selected day, the view, the scroll position and the draft.
- **Give flex and grid children `min-width: 0`.** Never put a fixed width or a fixed height on a text. Plan for longer words in Portuguese.
- **Align to one left edge.** The title, the text, the rows and the button start at the side margin. Use logical properties for each thing that has a direction.
- **Hint at hidden content.** A line of words that scrolls shows a part of the next word.
- **Respect the safe areas** with `env(safe-area-inset-*)` and `viewport-fit=cover`.
- **Content bleeds, controls do not.** A paper, a band and a scene reach the edge. A text and a control stay inside the margins.
- **The breakpoint is 1024.** Test the smallest screen (360 by 640) and the widest first.
- **Never park the main button where it can be cut**: behind the keyboard, or below the fold of a sheet. When the body of a sheet scrolls, its buttons stay.
- Build columns with CSS Grid. No negative margin to undo a padding, except the band that crosses the screen. No `calc()` to escape a parent.

### The date of a day

The date stands between two arrows on Hoje and on Calendário. On Hoje, today and tomorrow show the day and the full month (`December 24`). Another day shows the short weekday and the short month (`Tue, Dec 15`), and a screen under 375 wide leaves the weekday out. `formatDayRowDate` holds this form. A press on the date returns to today. On today it does nothing. The name for a screen reader holds the date and, away from today, the way back. Each arrow has a target of at least 44. The text stays on one line at 360 in both languages, and it never breaks in two.

### Lists

- All the lines of a list start at the same place. A habit has its mark, its name at 16/500, one line of facts at 13, and its check at the right.
- A sub-habit is 16 further in for each level, with a smaller mark and its own check. No tree line.
- **A habit with no emoji shows the first letter of its name in a quiet circle, on every screen.** The circle is `--bg-elev-2` and the letter is `--fg-1` at 500, never under 12. The circle is 24 in a row, 20 in a sub-habit row, 34 on the dial (44 in a window), 64 in front (72 in a window) and 72 in the ring of the habit page. A name with no letter and no number shows a small point in the circle. `HabitMark` draws the emoji or the letter, and no screen draws its own.
- A done habit is quiet, with a filled check. In a list its name is struck out.
- A check is a circle of 24 with a line of 2, in a target of 48 by 52. The one in front of the day is 46 (60 in a window) and orange. The one of a sub-habit on the dial is 20. A done one is `--fg-1` with the tick of the paper color. A habit to avoid has a plus, and an X after the slip.
- A late habit says it with a word in the accent, never only with a color.
- A press on the name opens the habit. A press on the check logs it. The menu of the row is one press away, and a long press on a phone opens it too.
- **A habit has no color of its own.** A person tells it apart by its emoji, its name and its object.
- A habit is never frozen. A freeze belongs to a day, on Sequência.
- **Never move the list while a person reads it or acts on it.** A filter and a refetch never remount, dim or move the list.

## Listing

| count | rendering |
|---|---|
| **0** | The empty state: Orbit in its scene, one title that names what belongs here, and one button. Never a blank region. A count of zero uses the zero form of the text, such as `No habits`. |
| **1** | The normal row. Never a special layout. |
| **2 to 20** | The normal list. |
| **21 or more** | A list that draws only the rows in view, or pages, and a search. |

## States

**Every component ships its full state set before it is done: default, hover, focus, active, disabled, loading, error, empty, at capacity.** A missing state is an unfinished interface, not a follow-up.

**Anything that can carry an inferred value ships a tenth state, `proposed`.** Its rules live in `## Information architecture`. A form field, a row or a block that renders a machine-suggested value identically to a typed one is a defect, because the person cannot tell what they decided from what was decided for them.

**Every data surface ships the loading / empty / error triad.**

- **Loading:** a skeleton for any operation expected to exceed about 300ms. Below that, show nothing. The exceptions are a region that mounts while its data is pending, which draws its skeleton on the first frame so the first screen never shows a blank region, and a skeleton that already shows, which stays visible when the request key changes while the request is still pending. Never show a spinner. The skeleton is **shaped like the final layout** and occupies the final dimensions, so nothing shifts when data lands. Set `aria-busy="true"` on the updating region.
- **Empty:** a composed invitation to act. It says what this place is and how to fill it, with one clear next action. A search or filter empty state names the query and offers an exit. **Never park persistent information in an empty state**; it disappears the moment content exists.
- **Error:** see **Voice**. A screen that did not load shows one message and a text button to try again.
- **Disabled:** use native `disabled` when a control is genuinely unavailable. Use `aria-disabled="true"` only when the control must stay focusable and discoverable, and then block activation in the handler and explain why nearby. Never set both. A natively disabled control cannot carry a tooltip, so the reason goes in visible text beside it.
- **At capacity (the ninth state):** the surface has reached a real boundary, for example a plan limit or a list ceiling. **A boundary is not an error**: it uses neutral tokens, never `--status-bad`. It states the limit and the one action that changes it, and it carries **no upgrade call to action**.

## Voice

**Pillars.** Calm. No shame language on a missed day. No exclamation on success. The one exception is the title after a save, `Pronto!` / `Done!`. Quiet celebration. Describe, never sell. "ADHD-friendly" is allowed; "treats ADHD" is never.

**pt-BR register: "você", plain and warm, never corporate and never slang.** Address the reader directly. "Orbit" is never translated, and it carries `translate="no"` so auto-translation cannot garble them.

pt-BR is written as a Brazilian would say it. A word-for-word translation of the en string is a defect, even when it is grammatical.

**Tone flexes with the stakes:** warm on success, onboarding and empty states; neutral on routine actions and settings; calm and plain on errors and destructive confirmations; serious and explicit on data loss.

**The six Pierre rules**, extracted mechanically:

1. **The product speaks in the first person.** Orbit speaks: "Me diz o que você fez hoje. Eu registro."
2. **Short question, short answer.**
3. **A supporting line explains the MECHANISM, never restates the promise.** Every word is new.
4. **Genuinely colloquial** where pt-BR allows it. Never "otimize", never "potencialize".
5. **Zero exclamation marks.** Confidence, not euphoria. The one exception is the title after a save, `Pronto!` / `Done!`.
6. **A CTA is a plain verb.** "Começar grátis", never "Comece sua jornada".

### Rules

- **Strings stay short:** 1 to 2 words on buttons, answers, views and labels. Sentences live only in a sentence flow, a text, a description, an empty state, a question, the Orbit line and the moment after a save. A quick answer is in the person's words and has up to 4 words.
- **A text names the thing, never a place of the app.** Write "the list of today's habits", never "on Today". Never point to a color, a side or a button by its place.
- **Labels at compact width.** A view is one word. The caption of a fact fits its column. Write pt-BR first. Each label of the app stays on one line with no ellipsis at 360, 375, 390 and 412, in both languages, at font scale 1.0. At 320, which a browser reaches with zoom, a label may wrap.
- **Large accessibility text.** Above Android font scale 1.3 or web text zoom 130%, up to 200%, a label may wrap to more lines inside a taller row. It is never cut and never ends in an ellipsis. The icon and the control at the right align to the first line. The bar has no word, so a long press on an icon shows its name at the full text size, as [the large content viewer of Apple](https://developer.apple.com/documentation/uikit/uilargecontentviewerinteraction) does.
- **Say it once.** No header restating the intro beneath it. Each element does exactly one job.
- **Ban supporting copy by default.** Do not add a subtitle, a helper line, or a descriptive sentence beneath a heading, a label, a card, or a settings row. Prefer one concise, self-explanatory heading. Add supporting copy only when the owner asks for it, or when it genuinely prevents a misunderstanding or an error, and **never** to restate the heading above it. **The form-field carve-out is explicit and survives unchanged:** an input still carries a visible, persistent label, and its helper text still lives in the markup, per "a placeholder is never a field's only label" in **Accessibility**. The two rules are not in conflict, because a field label is not supporting copy.
- **The Orbit line is the one sanctioned supporting sentence.** It is one sentence in the first person, at most two lines at 360. It stands under the title or beside Orbit. A screen has at most one.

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
- **Reserve confirmation dialogs for genuinely destructive, irreversible actions.** A confirmation names the specific action and its consequence, never "Are you sure?". The moment after a save is not a confirmation. It asks nothing.
- **Never invent precise-looking numbers.** A figure comes from real data, is explicitly marked mock in the markup, or does not ship.
- **Never build a sentence by concatenating fragments around a variable.** Word order changes per language. Use full templated strings with pluralization.
- **Match the verb to the input device**: "tap" on mobile, "click" on web with a pointer, "select" when both are possible.
- **No em dash and no en dash** anywhere in copy, code, or this document. Use a comma, a period, or a hyphen.

### The banned-word set

Enumerated and greppable, enforced across copy and i18n strings without a taste call. Each entry declares its scope. **microcopy** = i18n string values. **long-form** = the landing page, ADRs and store copy. **both** = everywhere.

| # | pattern | scope |
|---|---|---|
| 1 | `!` on a success, completion or celebration string, except the title after a save, `Pronto!` / `Done!` | both |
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

- An upright tablet from 600 wide and 960 high uses the larger day arc. The habits keep the phone spacing.
- In the phone app from 1024 wide, each page uses a centered column of at most 740. A sentence with a desk puts the sentence and Orbit at the left, and the desk at the right. The desk takes 38% of the width, at most 480.

- Under 1024 a page takes all the width of the window, on a tablet too.
- From 1024 the paper of a page takes all the width beside the side column. Its content is one group of at most 1440, in the middle of that space, so the parts of a page never move apart on a wide monitor. The words are at the left, the scene is in the middle and the answers or the facts are at the right, inside the group. A text keeps a measure of 45 to 75 characters.
- On a moment, such as the plans, the lifetime plan and Orbit Wrapped, the words take at most 52% of the page and never more than 600, so the prices, the actions and Orbit stay whole from 1024. The words start below the line of the back arrow. When the height is not enough, the title gets smaller first, and then the words scroll.
- A row of Todos, Geral and the list of Hoje, and a row of the first steps under them, is at most 720 wide and starts at the left edge of the page, so the check stays near the name.
- In a window Progresso, Perfil, the habit, the goal and the plans have a side column of 400. The calendar has one of 320. The search page is one column of 640. The selected row of the command palette is semibold.
- The side column is 204 wide, or 84 when it is closed. A keyboard reaches each of its controls. Its choice of open or closed persists.
- Hover, the keyboard shortcuts and the command search belong to a window. Each function also has a way with a tap.
- **Desktop shell window bar:** the Windows desktop app has no native title bar. One 48px bar on the color of the paper, with no line, holds the menu action at the start, the drag area, and minimize, maximize or restore, and close at the end, each as `IconButton` at 20px, and the close hover fills with `--status-bad`. The menu action (`dots-vertical`, named Menu) opens the native menu of the shell as a popup under it. On Windows, a right-click on the drag area or on the menu action opens the window menu at the pointer, and a right-click on minimize, maximize or close opens nothing. The macOS shell hides its title strip, keeps the traffic lights at the start of the same bar and keeps its system menu bar, so it has no menu action. On macOS, one press and drag on the bar moves an inactive window. A document that draws no bar gets the native title bar back. The bar is one more top inset: under the root marker of the shell, `--safe-top` is the larger of the safe area and the 48px bar. The throttle screen draws its own bar. Web in a browser tab and mobile draw no bar.
- **Never hide a function at a breakpoint.** Change the layout, not the features.

### The allowed shell divergences, enumerated

Web and phone do the same thing. Only these differ:

1. The way round: the side column in a window, and the bar on a phone.
2. The command search and the keyboard shortcuts.
3. Hover.
4. The layout of a window, with the same parts, words and steps.

### Stacking

One z-index scale for both platforms. Overlays stack on a named layer, never on a number that you choose:

`sticky` (1100) < `scene` (1150) < `dropdown` (1160) < `modalBackdrop` (1200) < `modal` (1300) < `celebration` (1500) < `toast` (1600) < `tooltip` (1700).

The scene stands over the page and takes no press, except on Orbit itself. Local siblings use 1 to 9.

## Sub-screen navigation

Every sub-screen shows a visible back affordance, on both platforms and at every breakpoint. Hardware or browser back is never the only way out.

**Wayfinding.** Every screen answers: where am I, where can I go, what is there, and how do I get out.

**On a client-side route change**, update `document.title` to the new context (most specific first) and move focus to the new view's `h1` (given `tabindex="-1"`) or to `main`. Restore scroll position on back and forward navigation; scroll to top on forward navigation. Web only.

## Motion

Motion shows what changed and where it went. The state changes first, and the motion follows. Motion never queues a tap and never delays an action.

### Whether (the gate)

This section governs the app. The scenes of the landing page follow `### The landing page` in **Special surfaces**.

| cause | motion |
|---|---|
| a press on a control | the face shrinks at once: a round control to 0.86, a pill to 0.95, a check to 0.78 |
| a check | the circle fills at once, the tick draws in 300ms, and Orbit jumps |
| the day turns | the ring and Orbit's look follow the finger, and settle on a spring. Orbit's own ring turns the same way in one motion: one turn for a step, one steady speed for a fast scroll, and a soft stop |
| a word opens its answers | the desk comes up straight in 420ms, and Orbit goes to stand on it |
| an answer | the word changes in place. Orbit looks at the next question |
| a page opens or closes | the platform push on a phone, a short fade in a window. Tabs change at once |
| a sheet, a menu, a notice | straight in, faster out |
| a value that changed since the last visit | one roll or one sweep |
| the voice of the person | the bars follow the level |
| a keyboard shortcut, the command search | none |

Motion with no cause is limited to: Orbit and its objects in their scene, the beat of a skeleton, the points of a waiting answer, and the caret of a field.

### Orbit's motion

- **One canvas for each screen, and one Orbit.** A sheet or a moment that opens takes Orbit from the page, and gives it back when it closes. `packages/scene` holds the acts, and web and phone play the same ones. A screen gives the name of an act and the parts that it uses. Never add a second canvas, a second mascot drawing or another animation library.
- **Orbit is alive.** It blinks, breathes and looks at the next press. The eyes move on a soft spring. It looks at the word in change, at the answer under the pointer and at the field in focus.
- **The jump belongs to Orbit and to the objects.** A spring may pass its target only there, on a round control and on a check. A text, a desk, a sheet and a row never bounce.
- **Orbit never covers a word.** It stands on the page or on the edge of a sheet. When there is no room, it becomes smaller or it goes to the create button. A question screen with less than 44 of room has no Orbit.
- A menu covers Orbit, and Orbit never covers a menu. Orbit stands clear of the day name on the week line and of the number of today in the month.
- On a phone each route holds the places of its own Orbit, so a page under another page never moves the Orbit on top.
- The scene stops when it is out of view, below a sheet that does not hold it, when the app is in the background, and when `Orbit em movimento` is off. When nothing moves, it draws no frame.
- **The page never waits for the 3D.** The words and the controls work first. When a device cannot draw in 3D, or is late, the flat Orbit stands at the same place with the same size.
- **The scene is light.** On the web, the canvas covers only the part of the window that Orbit and the objects use. The scene draws at most 60 pictures a second, in a touch, a scroll or a quick move. At rest, when Orbit only blinks, breathes and looks around, it draws 30. On a slow device it draws 30, and then one still picture. `packages/scene/src/__tests__/cost.test.ts` holds the cost limit of each act. Never raise the limit to get a green check: make the act lighter.
- **Reduced motion:** each scene shows its best still frame. A change of state is an instant change of the face.

### Shared motion tokens

`packages/shared/src/theme/motion.ts` owns the durations, the easings and the springs of the interface for both platforms, in milliseconds. `packages/scene` owns the motion of Orbit and of the objects. No component owns a third scale.

- A desk and a sheet take at most 420ms. Every other part of the interface takes at most 280ms.
- Enter with `motionEasings.enter`, exit with `motionEasings.exit`, and change a state with `motionEasings.standard`.
- After the first paint, a change of theme cross-fades once in 220ms. The browser fades one snapshot of the page, so the cost does not depend on the number of elements. Under reduced motion it is instant.
- The operating system owns the time of a native push and of a native sheet.

**The daily streak moment.** The first check that adds a day to the streak shows the new number once a day, with Orbit happy. It never blocks a control. It closes itself after 2500ms, and a pointer or a focus on it holds it. It never shows for a past day, for an undo or for a slip. A milestone shows its own full paper in its place. A screen reader hears the final fact once.

### Hover

- **Each thing that you can press has a hover** in a window. A word gets darker or lighter by one step. A row that opens something underlines its name. A habit row of a list gets `--bg-hover` under the whole row in its place, 12 past its content on each side, with a radius of 20. A round control gets `--bg-hover`. A pill gets one step.
- **Only a thing that you can press has a hover.** A row stays at rest while the pointer is on a control inside it.
- A hover takes 200ms to 240ms in both directions. Declare the transition on the base rule, never inside `:hover`.
- Hover never uses `transform`.
- Gate it behind `@media (hover: hover) and (pointer: fine)`.
- A fill never touches its content. Two fills never touch: `INTERACTION_FILL_CLEARANCE` keeps 8 between them.

### How

- **Animate `transform` and `opacity`**, named explicitly. Never `transition: all`. A color may change with its state. A track and a ring may sweep once.
- **Motion is interruptible.** A new press starts from what the eye sees now.
- **Continuous motion runs outside React**: CSS on web, Reanimated on the phone, and the renderer of the scene.
- Never animate an entrance from `scale(0)`. An exit is shorter than its entrance.
- **A press scales the face, never the target.** The hit area and the focus ring stay whole.
- A selection never moves the layout.
- **A control that waits for its own request** keeps its word and its size, is disabled and `aria-busy`, and its face beats (`SkeletonFace`). There is no spinner.
- Do not stagger a list that a person uses each day.
- Use `will-change` only when you saw a slow first frame.
- **Motion is never the only sign.** Each change also shows in a word, a shape or a color.

## Accessibility

The floor is **WCAG 2.2 Level AA**, and **WCAG is the gate while APCA is the tiebreaker above it**. **Automated testing covers only 30 to 50% of issues:** an axe or Lighthouse pass is an instrument reading, never a conformance verdict. Keyboard and screen-reader checks stay manual.

**The test matrix is keyed `route-or-journey x state x viewport x input-or-AT mode`.** Cover authenticated, empty, populated, loading, success, validation-error, permission-error, dialog, menu, disclosure and toast states where they exist. For axe, select all five tags, because they are incremental: `wcag2a,wcag2aa,wcag21a,wcag21aa,wcag22aa`.

| requirement | WCAG 2 AA | APCA preferred |
|---|---|---|
| Body text | 4.5:1 | Lc 90 |
| Large text (24px, or 18.5px bold) | 3:1 | Lc 60 |
| Non-text UI and graphics | 3:1 | Lc 30 |

### Perception

- **Never encode state or meaning in colour alone.** Every status must also be carried by an icon, a shape, a text label, or a position. A circle of the calendar shows the part of the day by the arc of its ring, and its name says it in words.
- **Non-text UI elements meet 3:1 against their adjacent surface.** `--track-empty` is derived to clear this floor on its worst permitted surface. `--fg-4` is canvas-only when used as a graphic.
- **Measure the pair that actually renders**, not the page background, and remeasure in both modes. A pair that passes in light can fail in dark.
- **Honour `prefers-contrast: more`** (see derivation rule 7). No part of the interface is translucent, so `prefers-reduced-transparency` has nothing to change.
- **Never ship a full-viewport moving background or an abrupt light and dark jump.** The scene moves only Orbit and its objects. `Orbit em movimento` in Preferências and the reduced-motion setting of the system stop it. The landing page changes its paper at each section and repeats its scenes, and its pause button stops all the motion.
- **Person-typed and Google-provided text gets the full row width first**: habit names, event titles and emails own the headline, with time, source and other metadata beneath. If the headline still does not fit, wrap only between words to at most two lines, then use an ellipsis. An unbroken token (an email, a URL, a code or a word longer than the row) never breaks inside itself: it stays on its line and ends in an ellipsis. Keep the full text one tap away in the row's destination or expanded state and in its accessible name. Habit detail reading headings remain unclamped: words wrap and oversized tokens ellipsize without scrolling, with the full title in the pencil editor input. Running prose, such as a paragraph or a sentence in a message, keeps `overflow-wrap: anywhere` as its last resort. App-authored labels never truncate.

### Keyboard and focus

- **Style controls with `:focus-visible`, never bare `:focus`.** Prefer the browser's own indicator with `outline-offset: 2px`, because it adapts to platform and forced-colours settings. Use a custom 2px ring from the accent token only where the design requires it, and only after inspecting the whole perimeter against every adjacent colour it crosses. Selection controls in this list take an inset 2px `--fg-1` ring in every selection state, and `tokens.fg1` on Android. The list is the segment, radio row, scale option, time option, period chip, weekday toggle, month day toggle, emoji option and date field day. The ring never repeats their accent selection ring, so each group keeps one focus look. A selected control keeps its selection ring under focus: the ring moves directly inside the focus ring, so a focused option never shows its selection by colour alone. **No surface may contain a keyboard trap.**
- **A non-control focus target draws no focus indicator.** A heading or container focused for wayfinding keeps programmatic focus and announcements without an outline or shadow ring. Every focusable control keeps exactly one indicator following its shape, with clearance from its content, including controls with `tabindex="-1"`.
- **Never remove a control's focus outline** without shipping a visible replacement in the same rule. In `forced-colors: active`, keep the default adjustment or use a system colour; never freeze the authored colour.
- **Use `:focus-within`** when a wrapper should light up while an inner input has focus.
- **Web `Input` autofill keeps the color of the paper.** The browser fill never shows, and the rule below the field stays the only line. Keep the native system colors in forced-colors mode.
- **Every pointer interaction needs a keyboard path**, following the ARIA APG patterns: Escape closes overlays, arrow keys move within composite widgets, Tab moves between widgets, Enter and Space activate. Only `tabindex="0"` and `tabindex="-1"`, never a positive value. Composite widgets use roving tabindex.
- **Provide a "Skip to main content" link as the first focusable element on the web shell**, and give in-page anchor targets `scroll-margin-top`. Web only.
- **The WCAG 2.5.8 AA baseline is a 24x24 CSS-pixel target. Orbit goes higher: 44 at least, and 48 or more for a check, a row, a main button and a place of the bar.** A day of the month fills its column. Expand a small mark with a transparent area on the button itself, never on the input, and never by a larger visible shape.
- **Seven days in one row:** the options divide the width equally with no wrap, each at least 24 wide and 44 high.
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

- **A placeholder is never a field's only label.** The question or the label stays in view above the field, and the placeholder carries an example. Three fields need no visible label: the composer, a search and an inline add row. Their placeholder says what to do, and their accessible name has the same words.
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
- **Anything that moves by itself for more than 5 seconds needs a pause that the person can reach.** For Orbit it is the `Orbit em movimento` / `Animate Orbit` switch in Preferências and the reduced-motion setting of the system.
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

**Plans.** The plans stand on the orange paper. Each price is one word group, and Orbit stands on the one that is chosen. The yearly plan is recommended, and the arithmetic of the saving is visible. The benefits are 3 to 6 results, never names of features. One main button follows the chosen plan. The way to stay on the free plan is as easy to find. The plans show the facts of Free and of Pro. A failed load of the plans shows one time, with no notice. A confirmed purchase always shows the Pro moment. An account with a lifetime plan sees its usage and no link to Pro.

**Wrapped.** Wrapped shows the closed month. The bars of its week page draw at 72% of the room, so Orbit has a place over them.

**Share.** The share sheet shows the poster with no flat mark and exports it with the mark. A period with no log, and a card that did not load, is one moment with Orbit, a title, one line and the three periods. It has no share button. A value of more than 3 characters is drawn at 104.

**A log with no connection.** On the phone the moment `Saved on this device` shows. The message of the offline log does not repeat while it shows. On the web a check or an undo with no connection waits in the browser for its account, also after the page closes, and goes out once, with one key, when the network returns. The notice area says `No connection. 1 change held on the device.` with no connection, `Sending 1 change.` while it goes out or after 4 seconds with no answer, and `Everything is synced.` once when all went out. A check and its undo made with no connection cancel each other. Any other change that shows its result before the answer is refused at once with `No connection. Reconnect to the internet and try again.` Sign out first sends what waits for at most 5 seconds, then asks `Sign out without sending?`.

### The landing page

**Scope.** These rules hold only for the pages of `orbit-landing-page`: the home page, the page of a missing address and the page of the waitlist link. On those pages they win over each other rule of this document. The app takes none of them. A rule that this part does not change also holds there. The pictures of the page are in `design/canvas/landing/`.

**Papers.** The page is two flat papers: dark `#09090B` and light `#FAFAFA`. Each section fills one paper from edge to edge. The papers alternate from section to section. Two papers meet at a straight edge, with no fade. The page shows both papers in each mode of the device. The text, the surfaces and the lines of a paper use the token values of its mode.

**Hero.** The hero is centred on the dark paper. Never put the text on one side and a picture on the other. The order is the scene, the headline, the sentence field, the supporting line, the buttons, the downloads and the three phones. The headline states the problem in the text colour and the answer in the accent. The headline and the main button are readable within 3 seconds, on the first screen. They never wait for the 3D. If the scene competes with the words, reduce the scene.

**Phones.** Three phones stand side by side below the buttons. They stand across the edge between the dark and the light paper. The centre phone stands upright and in front. The left and right phones stand behind it and tilt away from it. The left phone shows Hoje, the centre phone shows an Orbit conversation with a data block, and the right phone shows Calendário. The phone screens are dark. They are HTML with the data of the product, not pictures. Each frame is a generic device: draw no sensor cutout, no notch, no island and no side button. The phones do not float, do not scroll and take no focus. Orbit moves in front of them.

**Sections.** Each section has one title and one scene. The section of the three facts has one small scene for each fact. A feature section also has one real card of the product, in HTML. The scene shows what the title says, and Orbit acts on the card. A short line above a title is the voice of Orbit, in the first person. Never describe a feature beside a picture of a phone.

**Accent.** The orange `#C4530F` fills the main buttons and the whole Pro plan, with white text. The second part of each title takes the accent: `#ED773E` on the dark paper and `#C4530F` on the light paper. The accent also marks the bars, the rings and the marks of the product cards. The limit on where the accent goes does not hold on this page.

**Orbit.** Orbit is large and alive. It looks, blinks, jumps, turns its ring and follows the pointer. It is a solid with one plain colour and one darker tone. It is near-white on the dark paper and near-black on the light paper. Its size comes from its scene. Orbit keeps its drawing: one planet, two eyes, one ring and one orange moon. It has no mouth. It is sad only with a person who logs a slip: its eyes lean to each other, its ring hangs and it sinks, for a moment on the day and in the question about the habit that holds the sub-habits. It never says a word of blame. It is never happy because of a price or a slip.

**Objects.** Six objects stand for the habits of the person: the shoe, the clock, the medicine bottle, the plant, the glass and the book. A scene adds another object only when its section needs it, such as the house, the chain, the flag or the gift. An object has no face, because Orbit is the only character. Each object has flat colours, so colour is decoration here and never data.

**Motion.** Each scene repeats without an action of the visitor. A scene stops when it is out of view. One button on each page pauses all the motion and starts it again. With reduced motion, each scene shows one still picture. A spring may pass its target in a scene and on a button. A title below the first screen comes in word by word, one time. The page never moves the scroll position on its own.

**Without the 3D.** The words, the cards, the buttons and the form are HTML. The page stays complete without WebGL and without JavaScript.

**Type and shape.** The families stay Space Grotesk, Geist and Geist Mono. The titles use Space Grotesk 600 at a fluid size. A title may take more than one line. The titles and the text of a section may be centred. The radii, the space and the shadows of the page come from its drawing and not from the scales.

**Size and space.** The page is small, with a lot of air. The content is 1040 wide at most, in the middle, and 24 from each edge on a phone.

| part | phone | window |
|---|---:|---:|
| headline | 26 | 53 |
| title of the first and of the last scene | 30 | 60 |
| title of a section | 25 | 40 |
| text of a section | 14 | 16 |
| space above and below a section | 84 | 135 |

A section shows its title, its scene and its card in one view. Never make a title larger to fill a space. The title, the scene and the card have a clear gap between them, and nothing touches the edge of its paper except a scene that stands on it.

**Buttons.** A main button is an orange pill. The other buttons are a pill with a line or a neutral pill. The button inside the Pro plan is white. A button lifts on hover and shrinks on press.

**Lifted bans.** Only these bans do not hold on the landing page:

- the accent outside the places that the app allows;
- a light paper beside a dark paper;
- objects and scenes around Orbit;
- a pill in the hero, a pill outside `PillButton`, and a hover that uses `transform`;
- a spring that passes its target;
- a radius, a space or a shadow outside the scales;
- a title that wraps.

The bans of glow, gradient wash, Liquid Glass, sparkle icon, a fourth font family, false numbers, long dashes and text below 12 hold on the landing page too.

**Landing reference galleries.** `saaspo.com` and `saasframe.io` are recorded references for **landing and marketing surfaces only**, and for the shape of a spec rather than its content. **Never cite either for a product surface.** Marketing calm is not product density.

## External component sources

No component library gives its look to Orbit. An outside component may give its behavior (focus, dismissal, keyboard). Its look comes from the tokens and the kit.

## Bans

Each ban holds in the app. Each ban also holds on the landing page, except the bans that `### The landing page` lifts.

- **No card, no border and no background behind a row, a group or a section** at rest. The widget is the one exception.
- **No solid orange outside the next step** on a calm screen. The accent also marks the words that can change, the second line of a title, the current point, and the full paper of a band or a moment. Nothing else.
- **No button wider than its word**, and no button in the middle of an empty line.
- **No word in the bar, and no control that floats over a list.** The side column of a window has an icon and a word. The create button lives in the bar.
- **No glow, no gradient, no glass, no texture, no blur.**
- **No sparkle icon.** The AI is Orbit.
- **No bubble around an answer of Orbit.** Only the message of the person has one.
- **No bounce outside Orbit, the objects, a round control and a check.**
- **No text below 12, no uppercase label and no mono label.**
- **No second mascot drawing, no second canvas and no illustration library.** Orbit and the objects come from `packages/scene`.
- **Orbit never covers a word, a control or a menu.** Orbit has no mouth, and it is sad only after a slip.
- **No spinner.** No `ActivityIndicator`, no rotating icon and no `animate-spin`. A page that loads shows `PageSkeleton`, and a control that waits shows its skeleton face. `local/no-spinner` enforces it.
- **No create button and no bar before the page.** The page comes as one, with its skeleton. The bar and its create button always stand on an empty Today and on a page that did not load.
- **No color for a habit**, and no color as the only sign.
- **The internal AI risk class never shows.** Each write of the AI shows a preview that the person approves first.
- **No fabricated number, rating or review** in the app.
- No raw hex, no `oklch()` literal in a shared token, no accent `rgba` in a component and no theme branch in a component.
- No em dash and no en dash. No uppercase typed into a string. No `<br>` to break a text by hand.
- No icon outside 16, 20 and 24. No icon alone without a name.
- No new font family. Space Grotesk, Geist Sans and Geist Mono only.
- No spacing outside the scale and its four named exemptions. No `space-x-*` and no `space-y-*`.
- No `transition: all`, and no hover that uses `transform`.
- No `h-screen`. Use `min-h-dvh`.
- No z-index outside the scale.
- **No app-authored label, title or button that is cut or ends in an ellipsis**, in either language, from 360 wide. At large text a label may wrap. A text that a person typed follows **Measure and wrapping**.
- **No fill that touches its content.**
- **No link inside a sentence as the only action of a row.** The row is the action. The words of a sentence flow are buttons, and they are the exception.

## Repeat reminder surfaces

The reminders of a habit offer `Repeat every` for each task and each schedule. It replaces the relative and the fixed reminders. The person sets the interval, the first hour and the optional active hours, also over midnight. All day is the default. The choice stays in the draft until Save.

The row of the habit shows the next time in words. The page of the habit shows it too, and `Done at` corrects the hour of a check, with the hour of the reminder one press away. The hours follow the clock of the person and the zone of the account. When the API gives no next time, the app shows none.

On Android, Done in the notification runs without the app. When it fails, one notification takes its place and opens the habit. On web, a failed Done opens the habit. The notification preference controls all of them.
