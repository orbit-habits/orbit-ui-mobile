export const MAX_ACTIVE_HABITS = 1000
export const MAX_HABIT_TITLE_LENGTH = 200
export const MAX_HABIT_DESCRIPTION_LENGTH = 10000
export const MAX_HABIT_EMOJI_LENGTH = 32
export const MAX_CHECKLIST_ITEM_LENGTH = 500
export const MAX_CHECKLIST_ITEMS = 50
export const MAX_SUB_HABITS = 20
export const MAX_TAG_NAME_LENGTH = 50
export const MAX_TAGS_PER_HABIT = 5
export const MAX_GOALS_PER_HABIT = 10
export const MAX_HABITS_PER_GOAL = 20
export const MAX_GOAL_TITLE_LENGTH = 200
export const MAX_GOAL_UNIT_LENGTH = 50
export const MAX_GOAL_PROGRESS_NOTE_LENGTH = 500
export const MAX_SCHEDULED_REMINDERS = 5
export const MAX_API_KEY_NAME_LENGTH = 50
export const MAX_PROFILE_NAME_LENGTH = 50

/** An API key with no expiry. It lives here and not with the key form, so the step-up session of every page loads no form schema (orbit-tickets#3160). */
export const API_KEY_EXPIRY_DEFAULT = ''
export const MAX_REMINDERS_PER_HABIT = 15
const MINUTES_PER_DAY = 24 * 60
export const MIN_RELATIVE_REMINDER_MINUTES = -(MINUTES_PER_DAY - 1)
export const MAX_RELATIVE_REMINDER_MINUTES = 7 * MINUTES_PER_DAY
