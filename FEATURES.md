# What Orbit does

> **At a glance** - the features of the app on web, on the desktop, on Android and on iPhone, the counts of the Orbit AI
> and MCP tools, and the social references that stay for compatibility.
> The counts are pinned to `thomasluizon/orbit-api` commit
> `50c3fd23d7572a3a23fae67b04a792a9644710ea`; recount after API changes.

## The app

Web and phone have the same features, except where a line names a platform.

### Habits

- Create a habit or a task as a sentence, with the words read on the device, or in the conversation.
- Repeat each day, on chosen days, on days of the month, every some days, weeks, months or years, or some times in a period, with an interval of weeks, a start date and an end date.
- Tasks with a date or with no date.
- Sub-habits, checklists with saved templates, tags, a description with links, an emoji and a linked goal.
- Suggestions of Orbit for the emoji, the tags, the repeat, the checklist and the sub-habits.
- Habits to avoid, with their slips, the days without a slip and the slip alert.
- Reminders before the hour, at a fixed hour or on a repeat interval with active hours, and `Done at` to correct the hour of a check.
- Log, undo, skip, reschedule, duplicate, move under another habit, order by hand and delete with undo.
- The page of a habit: the last 30 turns of its repeat, its streak, its record, its rate, its history and its reminders.

### Today

- The day as a ring of habits round Orbit, with the day before and after, and the list of all habits and of the habits with no date.
- A field that filters the list in place, and a filter by repeat.
- The selection of many habits to log, move, skip or delete.
- The first steps of a new account, the day with everything done, and the return after days away.
- The line of Orbit: a check-in, a word for a person who comes back, or the summary of the day.
- The smart search of habits by name, description, tag and sub-habit. In a window, the command search and the keyboard shortcuts.

### Calendar

- The month, the week, a range of dates and the agenda, with a page for a day and a switch for recurring habits.
- Google Calendar: events beside the habits, the choice of calendars, the import of events as habits and the sync.

### Progress

- The last 30 days, the completion rate, the best weekday, the most consistent habit and the activity calendar.
- The streak with its tier, its freezes and the repair of a day.
- Goals with an amount or a streak, a deadline, notes, a history and linked habits.
- Levels, experience points and achievements.
- Orbit Wrapped for a week, a month and a year, and the cards to share: progress, a streak and an achievement.

### Orbit, the AI

- The conversation by text, voice, photo and file, with a queue of messages and a library of ideas.
- Changes that the person approves in a preview, questions with quick answers, and blocks with live data.
- Proposals for a late or a slipping habit, a review of a habit or a goal, the daily recap and the notifications of Orbit.
- The connection with Notion, API keys with chosen access and an expiry date, and MCP for `Claude Web` and `Claude Code`.

### Account

- Sign in with an email code, Google or Apple, and a second code before a sensitive action.
- Portuguese and English, light and dark, the clock, the first day of the week, the time zone, `Orbit em movimento` and the tasks with no date on the list of today.
- The onboarding, the guide, the inbox of notices, push notifications for each device and product emails.
- The free plan, the Pro trial, Orbit Pro by month or by year, the invoices and the restore of a purchase.
- The invite link with its reward.
- Data export, usage analytics, fresh start, account deletion and support.

### Platforms

- The widget of the home screen on Android and iPhone. It shows the habits of the day and never logs one.
- The app for Windows and macOS, with its menu and its updates.
- Logs with no connection on the phone. They wait on the device and sync later.

## Orbit AI

`orbit-api/src/Orbit.Api/Extensions/ServiceCollectionExtensions.AiServices.cs` registers
**75 `IAiTool` implementations**.

Orbit's AI gets **73**: `AiToolRegistry.GetAll()` leaves out each `IMcpOnlyAiTool`. The two such tools, the
administrator-only `ManageFeatureFlagsTool` and `SetProactiveAiPreviousNameTool`, never reach Orbit's AI.

Synchronization trigger: after an `IAiTool` registration reaches deployed `orbit-api` `main`,
recount that source and update this total in a UI pull request.

## MCP

`orbit-api/src/Orbit.Api/Mcp/Tools/*.cs` contains
**97 `[McpServerTool]` methods across 17 tool classes**. Count the method attribute only, never the
`[McpServerToolType]` attribute on each class.

| Tool class | `[McpServerTool]` methods |
|---|---:|
| `AccountTools.cs` | 1 |
| `AgentTools.cs` | 8 |
| `ApiKeyTools.cs` | 2 |
| `CalendarTools.cs` | 4 |
| `ChecklistTemplateTools.cs` | 4 |
| `FeatureFlagTools.cs` | 1 |
| `FeatureTools.cs` | 1 |
| `GamificationTools.cs` | 3 |
| `GoalTools.cs` | 11 |
| `HabitTools.cs` | 30 |
| `NotificationTools.cs` | 7 |
| `NotionTools.cs` | 1 |
| `ProfileTools.cs` | 9 |
| `RecordPageTools.cs` | 4 |
| `SubscriptionTools.cs` | 4 |
| `SupportTools.cs` | 1 |
| `TagTools.cs` | 6 |

A non-administrator account gets **96 tools across 16 areas**: `orbit-api/src/Orbit.Api/Mcp/FeatureFlagToolAccess.cs`
hides the administrator-only `FeatureFlagTools.cs` tool from the tool list of every other account.

Synchronization trigger: after an `[McpServerTool]` method reaches deployed `orbit-api` `main`,
recount every tool class and update this table and its totals in a UI pull request.

## Retained social references

The social hub, feed, friends, cheers, cooperative challenges, and accountability pairs
have no client screens or actions on either platform. Sharing and referrals remain available.
The generated server contract and optional `socialOptIn` profile field remain for API
compatibility; neither exposes a social capability in the clients.

Earned achievements remain viewable after a capability is retired. The `team_player`,
`mission_accomplished`, and `battle_buddy` achievement names and descriptions stay in both
`en` and `pt-BR`, and the `Social` category remains supported. Both achievement screens resolve
copy by achievement ID, so removing these keys would break the display of earned badges.

Notifications targeting `/social`, `/public-profile`, or `/u/` are hidden from both inboxes
and their unread badges. The retired URLs remain in regression fixtures to verify that
stored notifications cannot restore removed destinations and that bulk mark-read still works.
