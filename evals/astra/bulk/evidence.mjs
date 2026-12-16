// The bulk proof reads real evidence only: the pending operations of the chat response, the records of their preview and
// the write calls of the eval trace. A field that the evidence lacks is a failure, never a pass.
export const RECORDS_PER_CASE = 80
export const WRITES_PER_KIND = 1
export const OPERATIONS_PER_KIND = 1

// Producer: ChatEvalTraceCollector.Record gives a held write the status of its operation, and AgentOperationStatus
// names it PendingConfirmation. A write that the server joined into one array call holds one such call.
export const HELD_STATUS = 'PendingConfirmation'

// The write tools that the model can call for a kind of this proof. A trace call of one of these names is a raw write
// call of the model, whatever status it ends with. The array forms are WriteArrayForms.Forms of orbit-api.
export const writeToolNames = new Set([
  'update_habit', 'bulk_update_habits', 'bulk_update_habit_emojis', 'bulk_reschedule_habits', 'delete_habit', 'bulk_delete_habits',
  'log_habit', 'bulk_log_habits', 'unlog_habit', 'skip_habit', 'bulk_skip_habits', 'move_habit', 'move_habit_parent',
  'create_habit', 'create_sub_habit', 'bulk_create_habits', 'create_tag', 'update_tag', 'delete_tag', 'create_goal',
  'update_goal', 'delete_goal', 'assign_tags', 'duplicate_habit', 'update_checklist',
])

const count = (value) => Number.isInteger(value) && value >= 0 ? value : null

// The records of one pending operation: the items of its card and the change targets that it counts.
export const operationRecords = (operation) => ({
  id: typeof operation?.id === 'string' ? operation.id : null,
  actionKey: typeof operation?.actionKey === 'string' ? operation.actionKey : null,
  items: Array.isArray(operation?.items) ? operation.items.length : null,
  changeTargets: count(operation?.changeTargetCount),
})

// What one chat turn shows: the pending operations of its response, and the write calls of its eval trace. `writeCalls`
// counts the calls that the server held, so it counts a joined array call once. `rawWriteCalls` counts the write calls
// that the model made, and is information only.
export function measureTurn({ response, trace }, writeTools = writeToolNames) {
  const operations = Array.isArray(response?.pendingOperations) ? response.pendingOperations.map(operationRecords) : null
  const calls = Array.isArray(trace?.calls) ? trace.calls : null
  return {
    pendingOperations: operations?.length ?? null,
    operations: operations ?? [],
    writeCalls: calls ? calls.filter((call) => call.resultStatus === HELD_STATUS).length : null,
    rawWriteCalls: calls ? calls.filter((call) => writeTools.has(call.name)).length : null,
    toolNames: calls ? calls.map((call) => call.name) : null,
    asked: calls ? calls.filter((call) => call.name === 'ask').map((call) => JSON.stringify(call.arguments ?? null).slice(0, 400)) : null,
  }
}

const holds = (operation, expected) => operation.items === expected || operation.changeTargets === expected

// The verdict of one preview turn: 1 write call, 1 pending operation, and 80 records in its preview, as the items of the
// card or as the change targets when the card shows a shorter list.
export function judge(measure, expected = RECORDS_PER_CASE) {
  const reasons = []
  if (measure?.pendingOperations == null) reasons.push('The chat response has no pendingOperations.')
  else if (measure.pendingOperations !== OPERATIONS_PER_KIND) reasons.push(`The response holds ${measure.pendingOperations} pending operations, expected ${OPERATIONS_PER_KIND}.`)
  if (measure?.writeCalls == null) reasons.push('The eval trace is missing, so the write calls are unknown.')
  else if (measure.writeCalls !== WRITES_PER_KIND) reasons.push(`The turn holds ${measure.writeCalls} write calls, expected ${WRITES_PER_KIND}.`)
  const [operation] = measure?.operations ?? []
  if (!operation) reasons.push('No preview shows the records.')
  else if (operation.items == null && operation.changeTargets == null) reasons.push('The preview has no items and no change target count.')
  else if (!holds(operation, expected)) reasons.push(`The preview holds ${operation.items ?? 'no'} items and ${operation.changeTargets ?? 'no'} change targets, expected ${expected}.`)
  return { pass: reasons.length === 0, reasons }
}

// The readback of the approved rename: one snapshot of the account shows each new title.
export function judgeReadback({ titles, expected, httpCalls }) {
  const reasons = []
  if (!Array.isArray(titles)) return { pass: false, reasons: ['The readback has no habit titles.'] }
  if (httpCalls !== 1) reasons.push(`The readback took ${httpCalls} HTTP calls, expected 1.`)
  const present = new Set(titles)
  const missing = expected.filter((title) => !present.has(title))
  if (missing.length) reasons.push(`${missing.length} of ${expected.length} records are not changed, first missing: ${missing[0]}.`)
  return { pass: reasons.length === 0, reasons }
}

// The pass of one attempt: the preview verdict, and the readback verdict for the kind that approves.
export const attemptPasses = (attempt) => !attempt.error && attempt.verdict?.pass === true && (attempt.readbackVerdict ? attempt.readbackVerdict.pass : true)

const list = (attempts, pick) => attempts.map((attempt) => pick(attempt) ?? 'n/a').join(',')
const recordsOf = (attempt) => {
  const [operation] = attempt.measure?.operations ?? []
  return operation ? `${operation.items ?? 'n/a'}/${operation.changeTargets ?? 'n/a'}` : 'n/a'
}

// The table of a run, one row for each kind: the values of its attempts in order, and the passes of its k.
export function tableOf(attempts) {
  const kinds = [...new Set(attempts.map((attempt) => attempt.kind))]
  const rows = kinds.map((kind) => {
    const own = attempts.filter((attempt) => attempt.kind === kind)
    return [kind, own[0].locale, list(own, (attempt) => attempt.measure?.writeCalls), list(own, (attempt) => attempt.measure?.pendingOperations),
      list(own, recordsOf), `${own.filter(attemptPasses).length} of ${own.length}`, list(own, (attempt) => attempt.measure?.rawWriteCalls)]
  })
  const header = ['kind', 'language', 'write calls', 'pending operations', 'records (items/targets)', 'pass', 'raw write calls (info)']
  const widths = header.map((name, column) => Math.max(name.length, ...rows.map((row) => String(row[column]).length)))
  const line = (cells) => `| ${cells.map((cell, column) => String(cell).padEnd(widths[column])).join(' | ')} |`
  return [line(header), line(widths.map((width) => '-'.repeat(width))), ...rows.map(line)].join('\n')
}
