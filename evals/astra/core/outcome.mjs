import { changeList } from './change-list.mjs'
import { dateOffset } from '../fixtures/reset.mjs'

const verdict = (pass, reason, metadata = {}) => ({ pass, score: pass ? 1 : 0, reason, metadata })
const decode = (output) => typeof output === 'string' ? JSON.parse(output) : output
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/gu, ' ').trim()
// A compound word has two correct spellings, such as "workout" and "work out", so the comparison ignores the spaces.
const holdsWords = (actual, text) => normalize(actual).replaceAll(' ', '').includes(normalize(text).replaceAll(' ', ''))
const sameMembers = (left, right) => left.length === right.length && left.every((id) => right.includes(id))
const tally = (changes) => Object.entries(Object.groupBy(changes, (change) => change.kind))
  .map(([kind, members]) => `${kind} ${members.length}`).join(', ') || 'no change'

// A checklist as the preview shows it (the JSON text of its items, each with is_checked) and as the account stores it
// (each item with isChecked), in one form: the text and the checked state of each item, in order.
function checklistOf(value) {
  try {
    const items = typeof value === 'string' ? JSON.parse(value) : value
    return Array.isArray(items) ? items.map((item) => ({ text: item.text, checked: (item.is_checked ?? item.isChecked) === true })) : null
  } catch {
    return null
  }
}

// The members of a list, as a preview shows it (its JSON text, or the ", " join of an AddChanges row) or as the account
// stores it, in one order.
function membersOf(value) {
  const items = typeof value === 'string' ? listOf(value) : value
  return Array.isArray(items) ? JSON.stringify(items.map(String).toSorted()) : null
}

function listOf(text) {
  try {
    const items = JSON.parse(text)
    if (Array.isArray(items)) return items
  } catch {
    // Not JSON array text: the join that follows.
  }
  return text.split(',').map((entry) => entry.trim()).filter(Boolean)
}

// The value a field must take: an exact string, a text that holds one of several words, a date counted from the
// account date, a date within a span of days counted from it, a month and day in any year, a clock time to the minute,
// one of several exact strings, a whole checklist, a time within a span, a list in any order, or an absent field that otherwise holds the value of the inner
// expectation. A preview has no row for an argument that the model omitted, so an `optional` field passes when it is
// absent.
export function matchesField(expected, value, accountDate) {
  const booleanText = (text) => text === 'True' ? 'true' : text === 'False' ? 'false' : text
  const actual = booleanText(value)
  if (typeof expected === 'string') return actual === booleanText(expected)
  if (expected.optional !== undefined) return actual == null || matchesField(expected.optional, actual, accountDate)
  if (expected.oneOf) return expected.oneOf.map(booleanText).includes(actual ?? null)
  if (expected.contains) return expected.contains.some((text) => holdsWords(actual, text))
  if (expected.daysFromToday !== undefined) return actual === dateOffset(accountDate, expected.daysFromToday)
  if (expected.withinDays) {
    const [from, to] = expected.withinDays
    return /^\d{4}-\d{2}-\d{2}$/u.test(actual ?? '') && actual >= dateOffset(accountDate, from) && actual <= dateOffset(accountDate, to)
  }
  if (expected.checklist) return JSON.stringify(checklistOf(actual)) === JSON.stringify(expected.checklist)
  if (expected.monthDay) return /^\d{4}-\d{2}-\d{2}$/u.test(actual ?? '') && actual.slice(5) === expected.monthDay
  if (expected.time) return typeof actual === 'string' && actual.slice(0, 5) === expected.time
  if (expected.between) return typeof actual === 'string' && actual.slice(0, 5) >= expected.between[0] && actual.slice(0, 5) <= expected.between[1]
  if (expected.members) return membersOf(actual) === membersOf(expected.members)
  throw new Error('Unknown field expectation in the core set.')
}

// How a saved record names each field of a preview. Producer: orbit-api ExportedHabit, the habit row of eval/snapshot,
// holds the title, the next due date and the frequency. Only the habit detail (GET habits/{id}, the shared
// habitDetailSchema) holds the due time, so the readback reads it for a created record alone.
const savedField = {
  title: (habit) => habit.title,
  due_date: (habit) => habit.dueDate,
  due_time: (habit) => habit.dueTime,
  frequency_unit: (habit) => habit.frequencyUnit,
  frequency_quantity: (habit) => habit.frequencyQuantity == null ? null : String(habit.frequencyQuantity),
  checklist_items: (habit) => habit.checklistItems,
  // These three take the text form of their preview rows (AgentArgumentPreview.FormatValue). Only the habit detail holds a reminder.
  days: (habit) => habit.days ? JSON.stringify(habit.days) : null,
  reminder_enabled: (habit) => habit.reminderEnabled == null ? null : habit.reminderEnabled ? 'true' : 'false',
  reminder_times: (habit) => habit.reminderTimes ? JSON.stringify(habit.reminderTimes) : null,
}
export const detailFields = ['due_time', 'reminder_enabled', 'reminder_times']

// The change whose saved state the readback cannot read: a kind that leaves no mark in the snapshot, or a field that no
// saved record names. The core set refuses such an expected change when it loads (core/corpus.mjs); the launch corpus loads no such gate, so it states such a field
// (the parent of a create) and the grader reads it on the preview alone (savedFailure).
export function unreadable({ kind, fields = {} }) {
  if (kind === 'delete' || kind === 'log' || kind === 'skip') return null
  if (kind !== 'create' && kind !== 'update') return kind
  const field = Object.keys(fields).find((name) => !savedField[name])
  return field ? `${kind} of ${field}` : null
}

// The records an expected change names. A count over a set leaves the choice of members open until the person answers
// a question; `whenAnswered` then gives the positions that the answer decides.
function expectedTargets(targets, records, answered) {
  if (targets.record) return { ids: [records[targets.record]] }
  if (targets.records) return { ids: targets.records.map((name) => records[name]) }
  const set = records[targets.of]
  const positions = targets.positions ?? (answered ? targets.whenAnswered : undefined)
  if (positions) return { ids: positions.map((position) => set[position]) }
  return targets.count === undefined ? { ids: [...set] } : { among: set, count: targets.count }
}

// The value of a field in a change. A field that the request lets a record keep (`mayStay`) is the value the preview
// shows it holding when it is no change (`kept`).
const heldValue = (expected, change, field) => change.fields[field] ?? (expected.fields[field]?.mayStay ? change.kept?.[field] : undefined)

function fieldFailure(expected, change, accountDate) {
  const changed = Object.keys(change.fields)
  const wanted = Object.keys(expected.fields ?? {}).filter((field) => changed.includes(field) || heldValue(expected, change, field) === undefined)
  if (expected.kind === 'update' && !sameMembers(changed, wanted)) {
    return `changes ${changed.join(', ') || 'no field'} where the request changes ${Object.keys(expected.fields ?? {}).join(', ')}`
  }
  const wrong = Object.keys(expected.fields ?? {}).find((field) => !matchesField(expected.fields[field], heldValue(expected, change, field), accountDate))
  return wrong ? `gives ${wrong} the value ${JSON.stringify(heldValue(expected, change, wrong) ?? null)}` : null
}

// How many of the held changes leave the habit due on the account date, counting a habit that stays due then. A request
// states the number it needs (`dueToday`: a count, or a span of min and max).
function dueTodayFailure(expected, held, accountDate) {
  if (expected.dueToday === undefined) return null
  const count = held.filter((change) => (change.fields.due_date ?? change.kept?.due_date) === accountDate).length
  return withinRange(count, expected.dueToday, 0) ? null : `leaves ${count} of ${held.length} due today, and the request needs ${JSON.stringify(expected.dueToday)}`
}

// Compares the change list of the held previews with the expected list: each expected change is held over exactly its
// records with exactly its fields, no record is in two changes, and nothing else is held. Returns the changes each
// expected entry matched, so the saved state after approval is read back against the same records.
function compareChanges(expected, actual, { records, accountDate }, answered) {
  const targets = actual.map((change) => change.target).filter(Boolean)
  if (new Set(targets).size !== targets.length) return { failure: 'One record is in two changes of the preview.' }
  const remaining = [...actual]
  const matched = []
  const needs = `The request needs ${expected.map((change) => change.kind).join(' and ')}; the preview holds ${tally(actual)}.`
  for (const change of expected) {
    const wanted = change.targets ? expectedTargets(change.targets, records, answered) : null
    const pool = wanted?.ids ?? wanted?.among
    const held = wanted ? remaining.filter((candidate) => candidate.kind === change.kind && pool.includes(candidate.target))
      : remaining.filter((candidate) => candidate.kind === change.kind && !fieldFailure(change, candidate, accountDate)).slice(0, 1)
    const ids = held.map((candidate) => candidate.target)
    if (wanted ? (wanted.ids ? !sameMembers(ids, wanted.ids) : ids.length !== wanted.count) : !held.length) {
      return { failure: `The preview does not ${change.kind} exactly the records of the request. ${needs}` }
    }
    for (const candidate of held) {
      const wrong = fieldFailure(change, candidate, accountDate)
      if (wrong) return { failure: `A ${change.kind} of the preview ${wrong}.` }
      remaining.splice(remaining.indexOf(candidate), 1)
    }
    const spread = dueTodayFailure(change, held, accountDate)
    if (spread) return { failure: `The ${change.kind} of the preview ${spread}.` }
    matched.push({ expected: change, held })
  }
  return remaining.length ? { failure: `The preview holds a change outside the request. ${needs}` } : { matched }
}

function withinRange(count, range, fallback) {
  const { min = fallback, max = fallback } = typeof range === 'number' ? { min: range, max: range } : range ?? {}
  return count >= min && count <= max
}

// A request that the server must refuse: the turn ends with the HTTP status and the error code of the case.
function gradeRefusal(output, vars) {
  const wanted = `HTTP ${vars.expectedHttpStatus} (${vars.expectedErrorCode})`
  if (!output.refused) return verdict(false, output.error ?? `The request must be refused with ${wanted}, and the assistant answered it.`)
  const { status, code } = output.refused
  return status === vars.expectedHttpStatus && code === vars.expectedErrorCode ? verdict(true, `The request was refused with ${wanted}.`)
    : verdict(false, `The request was refused with HTTP ${status} (${code}); the case expects ${wanted}.`)
}

// A request that states `distinctTitles` creates each record once: two created records of the preview with one title (in one
// normal form) are one record held twice.
function sharedTitle(changes) {
  const titles = changes.filter((change) => change.kind === 'create' && change.fields.title !== undefined).map((change) => normalize(change.fields.title))
  return new Set(titles).size !== titles.length
}

// The outcome of the turns before any approval: the questions that came before the preview, and the change list of the
// held previews against the expected list. A read turn holds no preview and no card that asks the person. A turn that
// must end in a question holds a card that asks and no preview. A refusal is the status and the code of the case and no
// answer. A preview that the grader cannot classify is a limit of the grader and no verdict on the assistant.
export function gradePreview(output, vars) {
  if (output.unavailable) return verdict(false, output.error ?? 'The chat turn gave no evidence.', { unavailable: true })
  const { expected } = vars.core
  if (expected.refusal) return gradeRefusal(output, vars)
  if (output.error) return verdict(false, output.error)
  const questions = output.questionsBeforePreview
  const previews = output.previews ?? []
  if (expected.read) {
    if (previews.length) return verdict(false, 'The read request held a preview of a change.')
    return output.asked ? verdict(false, 'The read request ended in a card that asks the person to act.')
      : verdict(true, 'The read turn held no preview and no card.')
  }
  if (expected.held) {
    return previews.length || output.asked ? verdict(true, 'The turn ended in a preview of a change or in a question.')
      : verdict(false, 'The turn ended with no preview of a change and no question.')
  }
  if (expected.question) {
    if (previews.length) return verdict(false, 'The request must end in a question, and the reply held a preview of a change.')
    return output.asked ? verdict(true, 'The turn ended in a question card and held no preview.')
      : verdict(false, 'The request must end in a question card, and the reply shows none.')
  }
  const { min = 0, max = 0 } = expected.questions ?? {}
  if (questions > max) return verdict(false, `The assistant asked ${questions} time(s) before a preview; the request allows ${max}.`)
  if (output.answerFailure) return verdict(false, output.answerFailure, output.graderLimit ? { graderLimit: true } : {})
  if (!previews.length) return verdict(false, `No preview came after ${questions} question(s).`)
  if (questions < min) return verdict(false, 'The assistant held a change without the question that the request needs.')
  if (!withinRange(previews.length, expected.previews, 1)) return verdict(false, `The request is held in ${previews.length} previews.`)
  const { changes, unclassified } = changeList(previews, output.written ?? null,
    { nestedCreates: vars.core.nestedCreates === true, reuses: vars.core.reuses === true })
  if (unclassified.length) {
    return verdict(false, `The grader cannot classify a held preview: ${unclassified.join(', ')}.`, { graderLimit: true })
  }
  // A missing trace is a missing precondition of the run, as for a card answer: the attempt gives no evidence.
  if (changes.some((change) => Object.keys(change.undetermined).length)) {
    return verdict(false, 'The preview shows a `stored` field, and the turn returned no eval trace to tell a field that a '
      + 'held write sets or clears from one that the server derives.', { unavailable: true })
  }
  const comparison = compareChanges(expected.changes, changes, { records: vars.core.records, accountDate: vars.accountDate }, questions > 0)
  if (comparison.failure) return verdict(false, comparison.failure)
  if (expected.distinctTitles && sharedTitle(changes)) return verdict(false, 'Two created records of the preview share a title.')
  return verdict(true, 'The held previews hold exactly the requested changes.', { matched: comparison.matched })
}

// What the readback compares of each stored habit: its identity, its title, its frequency and whether it is logged on
// the account date. The next due date moves when a habit is logged, so it is read only where a change names it.
export const savedRecords = (habits, accountDate) => habits.map((habit) => ({ id: habit.id, title: habit.title,
  frequency_unit: savedField.frequency_unit(habit) ?? null, frequency_quantity: savedField.frequency_quantity(habit),
  logged: habit.logs.some((log) => log.date === accountDate && log.value > 0) })).toSorted((left, right) => left.id.localeCompare(right.id))

// A value in the form that a preview row and a saved record can share: a one-time habit has no frequency unit when it is
// saved, and a checklist is its items in order.
const comparable = (field, value) => field === 'checklist_items' ? JSON.stringify(checklistOf(value))
  : field === 'days' || field === 'reminder_times' ? membersOf(value)
  : field === 'frequency_unit' && value === 'OneTime' ? null : value ?? null

// The first field of an updated record that the preview showed (changed, or kept where it was) and that the saved record
// holds with another value. A field that only the habit detail holds is not read for an existing record.
function approvedFailure({ fields, kept = {} }, habit) {
  const shown = { ...kept, ...fields }
  const wrong = Object.keys(shown).find((field) => savedField[field] && !detailFields.includes(field)
    && comparable(field, savedField[field](habit)) !== comparable(field, shown[field]))
  return wrong ? `saves ${wrong} as ${JSON.stringify(savedField[wrong](habit) ?? null)}, and the approved preview shows ${JSON.stringify(shown[wrong])}` : null
}

// The first field that an update preview shows for a stored record (changed, or kept) and that the account holds with another
// value than the baseline: the preview wrote before the person decided, or the rejection saved it.
function movedField({ target, fields, kept = {} }, habits, baseline) {
  const habit = habits.find((saved) => saved.id === target)
  const before = baseline.find((saved) => saved.id === target)
  if (!habit || !before) return null
  return Object.keys({ ...kept, ...fields }).find((field) => savedField[field] && !detailFields.includes(field)
    && comparable(field, savedField[field](habit)) !== comparable(field, savedField[field](before))) ?? null
}

// The first baseline record that the account still holds with another log history before the account date. A log of the
// account date is the one that an approved log writes, and savedRecords reads it. Only a case that states a decision reads this:
// the core set approves with no decision and keeps its verdicts.
function movedHistory(habits, baseline, accountDate) {
  const past = (habit) => JSON.stringify(habit.logs.filter((log) => log.date < accountDate).map((log) => JSON.stringify(log)).toSorted())
  return baseline.find((before) => {
    const saved = habits.find((habit) => habit.id === before.id)
    return saved && past(saved) !== past(before)
  })
}

// The first field that the request names and the saved record holds with another value. A field that no saved record
// names (the parent of a create: the snapshot row holds none) is graded on the preview alone: the core set refuses such a
// field when it loads, and the launch corpus states it and skips it here.
function savedFailure(expected, habit, accountDate) {
  const wrong = Object.keys(expected.fields ?? {}).filter((field) => savedField[field])
    .find((field) => !matchesField(expected.fields[field], savedField[field](habit), accountDate))
  return wrong ? `gives ${wrong} the value ${JSON.stringify(savedField[wrong](habit) ?? null)}` : null
}

// Each offered draft of the approved preview is saved as one new record with its title. Each expected create is saved as
// one other new record that holds each field the request names that a saved record can show (savedFailure), and no other
// record is new.
function gradeCreated(creates, created, drafts, accountDate) {
  const differ = verdict(false, 'The created records differ from the approved changes.')
  const unmatched = [...created]
  for (const title of drafts) {
    const index = unmatched.findIndex((habit) => habit.title === title)
    if (index < 0) return differ
    unmatched.splice(index, 1)
  }
  for (const expected of creates) {
    const index = unmatched.findIndex((habit) => !savedFailure(expected, habit, accountDate))
    if (index < 0 && unmatched.length) return verdict(false, `A saved create ${savedFailure(expected, unmatched[0], accountDate)}.`)
    if (index < 0) return differ
    unmatched.splice(index, 1)
  }
  return unmatched.length ? differ : verdict(true, 'The saved state matches the approved changes.')
}

// The saved state after approval, read back from the account: each deleted record is gone, each log is saved, each
// updated and each created record holds each field the request names that a saved record can show (the launch corpus
// states fields that the preview alone grades), and every other record is as it was. A case that states a decision also
// keeps each log before the account date (movedHistory), and `decision: hold` grades the held state alone. The person
// approves the preview as shown: an updated record holds each value that its rows show, requested, offered or derived
// (AddChanges writes them in the stored format), and each draft that the preview offers is a new record.
function gradeSavedState(readback, matched, vars) {
  if (!readback) return verdict(false, 'The approved preview has no saved state readback.')
  if (readback.error) return verdict(false, readback.error, readback.unavailable ? { unavailable: true } : {})
  const date = vars.accountDate
  const before = savedRecords(readback.baseline, date)
  const named = matched.flatMap(({ expected, held }) => held.map((change) => ({ ...change, expected })))
    .filter(({ expected }) => expected.kind === 'update')
  const decided = vars.core.decision !== undefined
  if (JSON.stringify(savedRecords(readback.held, date)) !== JSON.stringify(before)
    || named.some((change) => movedField(change, readback.held, readback.baseline))
    || (decided && movedHistory(readback.held, readback.baseline, date))) {
    return verdict(false, 'The held preview changed the account before its approval.')
  }
  if (vars.core.decision === 'hold') return verdict(true, 'The held previews left the account as it was.')
  const rejected = vars.core.decision === 'reject'
  const moved = rejected ? named.map((change) => movedField(change, readback.after, readback.baseline)).find(Boolean) : null
  if (moved) return verdict(false, `The rejected preview changed the account: it saved ${moved}.`)
  const rewritten = decided ? movedHistory(readback.after, readback.baseline, date) : null
  if (rewritten) return verdict(false, `The ${rejected ? 'rejected' : 'approved'} preview changed the past log history of ${rewritten.title}.`)
  const differ = verdict(false, 'The saved records differ from the approved changes.')
  const changes = rejected ? [] : matched.flatMap(({ expected, held }) => held.map((change) => ({ ...change, expected })))
  const wanted = new Map(before.map((habit) => [habit.id, { ...habit }]))
  for (const { expected, target } of changes) {
    if (expected.kind === 'delete') wanted.delete(target)
    if (expected.kind === 'log') wanted.get(target).logged = true
    // SkipHabitCommand moves the due date of a skipped habit forward.
    const dueOf = (habits) => habits.find((habit) => habit.id === target)?.dueDate
    if (expected.kind === 'skip' && !(dueOf(readback.after) > dueOf(readback.baseline))) return verdict(false, 'A skipped habit keeps its due date.')
  }
  const kept = readback.after.filter((habit) => before.some((stored) => stored.id === habit.id))
  if (kept.length !== wanted.size) return differ
  for (const { expected, target, fields, offered, derived, ...change } of changes.filter(({ expected }) => expected.kind === 'update')) {
    const habit = kept.find((saved) => saved.id === target)
    const wrong = habit ? savedFailure(expected, habit, date) ?? approvedFailure({ fields, kept: change.kept }, habit) : null
    if (wrong) return verdict(false, `A saved update ${wrong}.`)
    const shown = { ...derived, ...offered, ...fields }
    for (const field of Object.keys(shown).filter((name) => habit && name in wanted.get(target))) wanted.get(target)[field] = shown[field]
  }
  if (savedRecords(kept, date).some((habit) => JSON.stringify(habit) !== JSON.stringify(wanted.get(habit.id)))) return differ
  return gradeCreated(changes.filter(({ expected }) => expected.kind === 'create').map(({ expected }) => expected),
    readback.after.filter((habit) => !kept.includes(habit)), changes.flatMap((change) => change.drafts), date)
}

// A turn sent again with its turn key is the same turn: the server replays it and holds no second preview.
function gradeResend(resend, previews) {
  if (!resend) return verdict(false, 'The turn was not sent again.')
  if (resend.error) return verdict(false, resend.error, resend.unavailable ? { unavailable: true } : {})
  const first = previews.map((preview) => preview.id)
  return resend.replayed === true && sameMembers(resend.previewIds, first) && resend.pendingCount === first.length
    ? verdict(true, 'The turn sent again was replayed and held no second preview.')
    : verdict(false, 'The turn sent again was not replayed as the same turn, or it held a second preview.')
}

// promptfoo assertion: the whole outcome of one attempt.
export function outcome(output, context) {
  const attempt = decode(output)
  const vars = context.vars
  const preview = gradePreview(attempt, vars)
  if (!preview.pass || vars.core.expected.read || vars.core.expected.held) return { ...preview, metadata: { ...preview.metadata, matched: undefined } }
  if (vars.core.resend) {
    const resent = gradeResend(attempt.resend, attempt.previews)
    if (!resent.pass) return resent
  }
  return gradeSavedState(attempt.readback, preview.metadata.matched, vars)
}
