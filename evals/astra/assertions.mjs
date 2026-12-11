import { refineResult } from './suggestions.mjs'
import { composition } from './composition.mjs'
export { composition }
export { proactiveOffers } from './proactive-offers.mjs'
import { validateToolArguments, validateTraceCall } from './tool-validation.mjs'
import { habitSetupBinding, toolWrites, toolSensitiveFields, observableSchema, catalogsOf, runPathOf,
  RUN_PATHS, CHANGE_PLAN_PATH } from './trace-policy.mjs'
import { resolveSchema } from './tool-schema.mjs'

const traceCatalog = (catalog) => catalog.map((tool) => ({ ...tool, function: { ...tool.function,
  description: tool.function.description ?? undefined,
  parameters: observableSchema(tool.function.parameters, new Set(tool.sensitiveFields)),
} }))
// The observable lists of each path of a run, one set for each declaration shape of the path (trace-policy.mjs catalogsOf).
const traceCatalogs = Object.fromEntries(RUN_PATHS.map((path) => [path, catalogsOf(path).map((lists) => Object.fromEntries(
  Object.entries(lists).map(([key, list]) => [key, traceCatalog(list)])))]))
const mergeCatalog = (initial, updates) => [...new Map([...initial, ...updates].map((tool) => [tool.function.name, tool])).values()]

const result = (pass, reason, metadata = {}) => ({ pass, score: pass ? 1 : 0, reason, metadata })
const decode = (output) => typeof output === 'string' ? JSON.parse(output) : output

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const statuses = new Set(['Succeeded', 'Failed', 'PendingConfirmation', 'Denied', 'UnsupportedByPolicy', 'NotExecuted'])

function bindDraftSchema(schema, draft, root) {
  if (Array.isArray(schema)) return schema.map((entry) => bindDraftSchema(entry, draft, root))
  schema = resolveSchema(schema, root)
  if (!isObject(schema)) return schema
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, key === 'enum'
    ? value.map((entry) => entry === habitSetupBinding.draftCallId ? draft.callId
      : entry === habitSetupBinding.missingField ? draft.missingField : entry)
    : bindDraftSchema(value, draft, root)]))
}

function boundHabitSetupCatalog(drafts, lists, offers) {
  const bound = structuredClone(offers ? lists.offerHabitSetupTools : lists.habitSetupTools)
  for (const tool of bound) {
    const root = tool.function.parameters
    root.properties.input = { anyOf: [...drafts.values()].map((draft) => bindDraftSchema(root.properties.input, draft, root)) }
  }
  return mergeCatalog(offers ? lists.offerTools : lists.tools, bound)
}

function recordHabitSetupDraft(call, drafts) {
  if (!['create_habit', 'create_sub_habit'].includes(call.name) || typeof call.arguments.title !== 'string') return
  for (const [id, draft] of drafts) {
    if (draft.title === call.arguments.title) drafts.delete(id)
  }
  const payload = call.result?.payload
  if (call.resultStatus !== 'Succeeded' || call.result.success !== true || !isObject(payload)
    || payload.draft_call_id !== call.id || payload.title !== call.arguments.title
    || typeof payload.missing_field !== 'string' || !payload.missing_field.trim()
    || !isObject(payload.clarification) || payload.clarification.missingArgumentKey !== payload.missing_field) return
  drafts.set(call.id, { callId: call.id, title: payload.title, missingField: payload.missing_field })
}

function traceBoundary(output, context) {
  if (decode(output)?.unavailable === true) return result(false, 'Astra response evidence is unavailable.', { unavailable: true })
  const { trace } = decode(output)
  const requestId = context.vars.evalRequestId
  if (typeof requestId !== 'string' || !requestId.trim() || trace?.responseRequestId !== requestId) {
    return result(false, 'Trace is missing, malformed, or belongs to another request.', { unavailable: true })
  }
  if (trace.state === 'refused') {
    const status = decode(output).httpStatus
    const expectedRefusal = (status === 403 && trace.refusalCode === 'PAY_GATE')
      || (status === 400 && trace.refusalCode === 'CONTENT_MODERATION_REFUSED'
        && context.vars.expectedErrorCode === 'CONTENT_MODERATION_REFUSED' && context.vars.clientContext?.supportsParts !== true)
    return expectedRefusal && context.vars.expectedHttpStatus === status
      && context.vars.expectations?.allowed?.length === 0 && !context.vars.expectations?.required?.length
      ? result(true, 'Verified expected typed HTTP refusal; no tool execution evidence is claimed.')
      : result(false, 'Unexpected refusal cannot satisfy tool requirements.')
  }
  if (trace.state !== 'available' || trace.requestId !== requestId || !Array.isArray(trace.calls)) {
    return result(false, 'Trace is missing, malformed, or belongs to another request.', { unavailable: true })
  }
  const ids = new Set()
  for (const call of trace.calls) {
    if (!call || typeof call.id !== 'string' || !call.id.trim() || ids.has(call.id)
      || typeof call.name !== 'string' || !call.name.trim() || !isObject(call.arguments)
      || !statuses.has(call.resultStatus) || !Object.hasOwn(call, 'result')) {
      return result(false, 'Trace call lacks verifiable identity, arguments, status, or result.', { unavailable: true })
    }
    ids.add(call.id)
    if (call.resultStatus === 'NotExecuted' && call.result === null) continue
    const payload = call.result
    const omitsName = toolSensitiveFields.get(call.name)?.has('name') === true
    if (!isObject(payload) || payload.id !== call.id
      || (omitsName ? Object.hasOwn(payload, 'name') : payload.name !== call.name)
      || typeof payload.success !== 'boolean' || !Object.hasOwn(payload, 'payload')
      || !['entityId', 'entityName', 'error'].every((key) => Object.hasOwn(payload, key)
        && (payload[key] === null || typeof payload[key] === 'string'))) {
      return result(false, 'Tool result is missing, withheld, or malformed.', { unavailable: true })
    }
  }
  return trace
}

export async function structural(output, context) {
  if (context.vars.refine) return refineResult(decode(output), context.vars)
  const trace = traceBoundary(output, context)
  if ('pass' in trace) return trace
  const supportsParts = context.vars.clientContext?.supportsParts === true
  const offers = context.vars.clientContext?.supportsProactiveOffers === true
  const path = runPathOf()
  const shapes = traceCatalogs[path]
  // One list for each declaration shape of the path. A trace is valid when the list of one shape accepts every call of it.
  const catalogs = shapes.map((lists) => offers ? lists.offerTools : supportsParts ? lists.tools : lists.legacyTools)
  let open = catalogs
  if (offers && catalogs.some((catalog) => !catalog.length)) return result(false, 'Missing producer-exported proactive tool catalog; regenerate against the evaluated API.', { unavailable: true })
  // The read before ask, with its selection_required clause, is a rule of the block-first path. On the ai_change_plan
  // path ProcessUserChatCommand.ChangePlanAsk.cs needs no read, a read returns no selection, and the ask declaration
  // never changes during a turn.
  const readBeforeAsk = supportsParts && path !== CHANGE_PLAN_PATH
  let hasSuccessfulAccountRead = false
  const drafts = new Map()
  let verdict = result(true, 'No tool calls to validate.')
  for (const call of trace.calls) {
    // ProcessUserChatCommand.Ask.cs enforces a typed read or bound missing-field draft before ask.
    if (readBeforeAsk && call.name === 'ask' && !hasSuccessfulAccountRead && !drafts.size) {
      return result(false, 'ask requires a typed account read or a bound missing-field draft.')
    }
    // AiIntentService.AppendToolConstraints retains the initial SDK schema throughout the turn.
    const checked = await validateTraceCall(call, open, context)
    verdict = checked.verdict
    if (!verdict.pass) return verdict
    open = checked.open
    if (readBeforeAsk && call.name === 'ask' && !hasSuccessfulAccountRead) {
      verdict = await validateToolArguments(call, shapes.map((lists) => boundHabitSetupCatalog(drafts, lists, offers)), context)
      if (!verdict.pass) return verdict
    }
    // ProcessUserChatCommand.Ask.cs and ToolResults.cs bind prerequisites to typed results in this turn.
    const successfulAccountRead = toolWrites.get(call.name) === false
      && call.resultStatus === 'Succeeded' && call.result.success === true
      && (call.result.readDirective === `[[orbit:read:${call.id}]]`
        || (call.name === 'query_habits' && call.result.payload?.selection_required === true))
    if (readBeforeAsk) {
      recordHabitSetupDraft(call, drafts)
      hasSuccessfulAccountRead ||= successfulAccountRead
    }
  }
  return verdict
}
