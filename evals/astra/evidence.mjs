import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { redactCredentials } from './credentials.mjs'
import { guid, guidPattern } from './fixtures/api.mjs'
import { catalogsOf, runPathOf, normalizeField } from './trace-policy.mjs'
import { schemaVariants } from './tool-schema.mjs'

// The private evidence file of one attempt, relative to the directory of its run.
export const evidencePath = (caseId, repeat) => `attempts/${encodeURIComponent(caseId)}-r${repeat}.json`

// An assertion that gave no evidence of the build: its precondition or its grader was not available.
export const unavailableAssertion = (assertion) => assertion.metadata?.unavailable === true || assertion.metadata?.graderError === true

// The directory of a run and its `attempts/` directory, which only their owner opens.
export function openPrivateEvidence(directory) {
  mkdirSync(`${directory}/attempts`, { recursive: true, mode: 0o700 })
  chmodSync(directory, 0o700)
  chmodSync(`${directory}/attempts`, 0o700)
}

// Writes evidence that only its owner reads, in one rename, so a reader never sees a partial file.
export function writePrivateJson(path, value) {
  const next = `${path}.next`
  writeFileSync(next, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  chmodSync(next, 0o600)
  renameSync(next, path)
}

function collectStrings(value, withheld) {
  if (typeof value === 'string' && value) withheld.add(value)
  else if (value && typeof value === 'object') Object.values(value).forEach((child) => collectStrings(child, withheld))
}

// An identity value: a GUID, or 32 hex digits. `identitiesInText` finds each one inside a longer text.
export const identity = new RegExp(`^(?:[0-9a-f]{32}|${guidPattern})$`, 'i')
export const identitiesInText = new RegExp(`\\b(?:[0-9a-f]{32}|${guidPattern})\\b`, 'gi')
const guidsInText = new RegExp(`\\b${guidPattern}\\b`, 'gi')

// An id-shaped field can hold a public name such as the surface id today, so only identity values are withheld.
export function collectIdentities(value, withheld) {
  if (typeof value === 'string' && identity.test(value)) withheld.add(value)
  else if (value && typeof value === 'object') Object.values(value).forEach((child) => collectIdentities(child, withheld))
}

function bulkCreateItemSchemas(catalog) {
  return catalog.filter((tool) => tool.function.name === 'bulk_create_habits').flatMap((tool) => {
    const root = tool.function.parameters
    return schemaVariants(root, root).flatMap((schema) => schemaVariants(schema.properties?.habits, root))
      .flatMap((schema) => schemaVariants(schema.items, root))
      .filter((schema) => schema.type === 'object' && schema.properties)
      .map((schema) => ({ schema, root }))
  })
}

function observableEncodedArguments(value, schemas, sensitiveFields, withheld) {
  let decoded
  try {
    decoded = JSON.parse(value)
  } catch {
    collectStrings(value, withheld)
    return null
  }
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded) || !schemas.length) {
    collectStrings(value, withheld)
    collectStrings(decoded, withheld)
    return null
  }
  return observableArguments(decoded, schemas, sensitiveFields, withheld)
}

function observableArguments(value, schemas, sensitiveFields, withheld, encodedItemSchemas) {
  const variants = schemas.flatMap(({ schema, root }) => schemaVariants(schema, root).map((schema) => ({ schema, root })))
  if (!variants.length || (variants.every(({ schema }) => [schema.type].flat()
    .every((type) => ['object', 'array', 'null'].includes(type))) && typeof value !== 'object')) {
    collectStrings(value, withheld)
    return null
  }
  if (Array.isArray(value)) {
    const items = variants.flatMap(({ schema, root }) => schema.items ? [{ schema: schema.items, root }] : [])
    return value.map((child) => observableArguments(child, items, sensitiveFields, withheld, encodedItemSchemas))
  }
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    const matches = variants.flatMap(({ schema, root }) => Object.hasOwn(schema.properties ?? {}, key)
      ? [{ schema: schema.properties[key], root }] : [])
    if (!matches.length || sensitiveFields.has(normalizeField(key))) {
      collectStrings(child, withheld)
      return []
    }
    return [[key, key === 'arguments' && typeof child === 'string' && encodedItemSchemas
      ? observableEncodedArguments(child, encodedItemSchemas, sensitiveFields, withheld)
      : observableArguments(child, matches, sensitiveFields, withheld, encodedItemSchemas)]]
  }))
}

function timingEvidence(timing) {
  if (!timing) return null
  return { totalMilliseconds: timing.totalMilliseconds,
    phases: timing.phases?.map(({ name, milliseconds, elapsedMilliseconds }) => ({ name, milliseconds, elapsedMilliseconds })) }
}

function collectMarkedValues(value, sensitiveFields, withheld) {
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (sensitiveFields.has(normalizeField(key))) collectStrings(child, withheld)
    else collectMarkedValues(child, sensitiveFields, withheld)
  }
}

export function sanitizeEvidence(value, withheld = new Set()) {
  if (typeof value === 'string') {
    let text = redactCredentials(value)
    for (const secret of [...withheld].sort((left, right) => right.length - left.length)) text = text.replaceAll(secret, '[redacted]')
    return text.replace(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]')
      .replace(guidsInText, '[redacted]')
      .replace(/\bBearer\s+[^\s"\\]+/gi, 'Bearer [redacted]')
  }
  if (Array.isArray(value)) return value.map((child) => sanitizeEvidence(child, withheld))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, sanitizeEvidence(child, withheld)]))
}

function resultEvidence(result, name) {
  if (!result || typeof result !== 'object') return null
  const scalar = (value) => ['string', 'number', 'boolean'].includes(typeof value) || value === null
  const payloadFields = ['status', 'item_count', 'habit_count', 'date_count', 'proposed_titles', 'dates', 'errorCode', 'error', 'arguments']
  return { success: typeof result.success === 'boolean' ? result.success : null,
    error: typeof result.error === 'string' ? result.error : null,
    payload: result.payload && typeof result.payload === 'object'
      ? { ...Object.fromEntries(payloadFields.filter((key) => Object.hasOwn(result.payload, key)
        && (scalar(result.payload[key]) || (Array.isArray(result.payload[key]) && result.payload[key].every(scalar))))
        .map((key) => [key, result.payload[key]])),
      ...(name === 'suggest_habits' && Array.isArray(result.payload.drafts) ? { drafts: result.payload.drafts } : {}),
      // Producer: orbit-api ChangeError (change, path, code). The message and the candidates stay out: they can name a record.
      ...(Array.isArray(result.payload.errors) ? { errors: result.payload.errors.filter((error) => error && typeof error === 'object')
        .map(({ change, path, code }) => ({ change: scalar(change) ? change : null, path: scalar(path) ? path : null, code: scalar(code) ? code : null })) } : {}) } : null }
}

function offerContextEvidence(vars, withheld) {
  const project = (value) => {
    if (Array.isArray(value)) return value.map(project)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).map(([key, child]) => {
      if (/token|credential|password|secret|cookie|authorization|cursor|revision|fingerprint|^(?:api|access|refresh)?key$/u.test(normalizeField(key))) {
        collectStrings(child, withheld)
        return [key, child === null ? null : '[redacted]']
      }
      if (normalizeField(key) !== 'surfaceid' && /ids?$/u.test(normalizeField(key))) {
        collectIdentities(child, withheld)
        return [key, child === null ? null : '[redacted]']
      }
      return [key, project(child)]
    }))
  }
  return project({ issuedOffer: vars.issuedOffer ?? null,
    selectedOfferKey: vars.clientContext?.selectedOfferKey ?? null })
}

export function attemptEvidence(entry, attempt) {
  const output = entry.response?.output
  // The declarations of the path of the run: an argument that only the other path declares is dropped as undeclared.
  const supportsParts = entry.testCase.vars?.clientContext?.supportsParts === true
  const { legacyTools, ...partLists } = catalogsOf(runPathOf())
  const catalog = supportsParts ? Object.values(partLists).flat() : legacyTools
  const withheld = new Set()
  const toolCalls = (output?.trace?.calls ?? []).map((call) => {
    const declarations = catalog.filter((candidate) => candidate.function.name === call.name)
    const sensitiveFields = new Set(declarations.flatMap((tool) => tool.sensitiveFields))
    const callArguments = call.name === 'ask' && call.arguments && typeof call.arguments === 'object'
      && !Array.isArray(call.arguments) && !Object.hasOwn(call.arguments, 'input')
      ? { input: call.arguments } : call.arguments
    const encodedItemSchemas = call.name === 'ask' && callArguments?.input?.form === 'pickList'
      ? (callArguments.input.action === 'create_habits' ? bulkCreateItemSchemas(catalog) : []) : undefined
    collectMarkedValues(call.result, sensitiveFields, withheld)
    return { name: call.name,
      arguments: observableArguments(callArguments, declarations.map((tool) => ({
        schema: tool.function.parameters, root: tool.function.parameters,
      })), sensitiveFields, withheld, encodedItemSchemas),
      resultStatus: call.resultStatus, ...(declarations.length ? { result: resultEvidence(call.result, call.name) } : {}) }
  })
  const evidence = sanitizeEvidence({ ...attempt,
    ...(entry.testCase.vars?.setupEvidence ? { setup: entry.testCase.vars.setupEvidence } : {}),
    ...(output?.httpError ? { httpError: output.httpError } : {}),
    ...(entry.testCase.vars?.offerFamily || entry.testCase.vars?.issuedOffer !== undefined ? { requestedAim: entry.testCase.vars.requestedAim ?? null,
      ...offerContextEvidence(entry.testCase.vars, withheld) } : {}),
    answer: output?.answer ?? null,
    ...(output?.trace ? { trace: { state: output.trace.state } } : {}),
    composition: (output?.composition?.parts ?? []).filter((part) => part?.type === 'block')
      .map((part) => ({ kind: part.kind, subtype: part.block?.kind ?? null })),
    toolCalls,
    timing: timingEvidence(output?.trace?.timing),
    ...(output?.offerReadback ? { offerReadback: output.offerReadback } : {}),
    renderError: output?.renderError ?? null,
    graderRationale: attempt.assertions.filter((assertion) => assertion.metric === 'finalAnswer')
      .map((assertion) => assertion.reason).join('\n') || entry.gradingResult?.reason || null,
  }, withheld)
  // A request id reaches the evidence only as a GUID that is no credential and no withheld value.
  const isPublicRequestId = (value) => typeof value === 'string' && guid.test(value) && redactCredentials(value) === value
    && !withheld.has(value)
  for (const field of ['requestId', 'responseRequestId']) {
    const value = output?.trace?.[field]
    if (isPublicRequestId(value)) evidence.trace[field] = value
  }
  for (const [index, turn] of (output?.offerReadback?.turns ?? []).entries()) {
    const recorded = evidence.offerReadback.turns[index]
    for (const [source, target] of [[turn, recorded], [turn.trace, recorded.trace], [turn.httpError, recorded.httpError]]) {
      for (const field of ['requestId', 'responseRequestId']) {
        const value = source?.[field]
        if (isPublicRequestId(value)) target[field] = value
      }
    }
  }
  const requestId = output?.httpError?.responseRequestId
  if (isPublicRequestId(requestId)) evidence.httpError.responseRequestId = requestId
  const setupRequestId = entry.testCase.vars?.setupEvidence?.requestId
  if (isPublicRequestId(setupRequestId)) evidence.setup.requestId = setupRequestId
  return evidence
}
