import { mkdirSync, writeFileSync } from 'node:fs'
import { summarizeLatency } from './latency.mjs'
import { attemptEvidence, evidencePath, openPrivateEvidence, unavailableAssertion, writePrivateJson } from './evidence.mjs'
import { groundingEvidence } from './grading-input.mjs'
import { ATTEMPTS_PER_CASE } from './attempts.mjs'
import { BLOCK_FIRST_PATH } from './trace-policy.mjs'

const providerUnavailable = (entry) => entry.response?.output?.unavailable === true

// `written` holds the row of each attempt that this run already wrote. The redaction of one attempt takes about 25 ms, so a
// run that wrote every attempt again after each new one spent most of its time here.
export function writeResults(results, directory = 'reports', written = new Map()) {
  openPrivateEvidence(directory)
  const repeats = new Map()
  const attempts = results.map((entry) => {
    const caseId = entry.testCase.metadata.id
    const repeat = (repeats.get(caseId) ?? 0) + 1
    repeats.set(caseId, repeat)
    if (written.has(entry)) return written.get(entry)
    const unavailable = providerUnavailable(entry) || entry.response?.metadata?.astraPreconditionFailure === true
      || entry.gradingResult?.componentResults?.some(unavailableAssertion)
    const attempt = { caseId, repeat, pass: entry.success === true && !unavailable,
      ...(unavailable ? { unavailable: true } : {}),
      httpStatus: entry.response?.output?.httpStatus ?? entry.response?.metadata?.astraHttpStatus ?? entry.response?.metadata?.http?.status ?? null,
      reason: entry.error ?? entry.response?.error ?? entry.response?.output?.error ?? entry.gradingResult?.reason ?? null,
      assertions: (entry.gradingResult?.componentResults ?? []).map((assertion, index) => ({
        metric: assertion.assertion?.metric ?? entry.testCase.assert?.[index]?.metric ?? null,
        pass: assertion.pass === true, reason: assertion.reason ?? null,
        ...(unavailableAssertion(assertion) ? { unavailable: true } : {}),
      })),
    }
    const evidence = attemptEvidence(entry, { ...attempt,
      groundingEvidence: groundingEvidence(entry.response?.output ?? {}, entry.testCase.vars ?? {}),
    })
    writePrivateJson(`${directory}/${evidencePath(caseId, repeat)}`, evidence)
    const row = Object.fromEntries(Object.keys(attempt).map((key) => [key, evidence[key]]))
    written.set(entry, row)
    return row
  })
  writePrivateJson(`${directory}/results.json`, attempts)
}

// The summary of one window. `path` is the path that the run measured (trace-policy.mjs runPathOf).
export function summarize(results, expectedCases, path = BLOCK_FIRST_PATH) {
  const descriptors = expectedCases.map((entry) => typeof entry === 'string' ? { id: entry } : entry)
  const cases = descriptors.map(({ id, family = 'legacy', locale = 'unspecified', readLatency = false }) => {
    const attempts = results.filter((entry) => entry.testCase.metadata.id === id)
    const passed = attempts.filter((entry) => entry.success === true && !providerUnavailable(entry) && !entry.gradingResult?.componentResults
      ?.some(unavailableAssertion) && entry.response?.metadata?.astraPreconditionFailure !== true).length
    const skipped = attempts.filter((entry) => entry.gradingResult?.componentResults
      ?.some((assertion) => assertion.metadata?.skipped === true)).length
    const unavailable = attempts.filter((entry) => providerUnavailable(entry) || entry.response?.metadata?.astraPreconditionFailure === true || entry.gradingResult?.componentResults
      ?.some(unavailableAssertion)).length
    const failed = attempts.some((entry) => entry.success !== true && !providerUnavailable(entry) && entry.response?.metadata?.astraPreconditionFailure !== true
      && (!entry.gradingResult?.componentResults?.some(unavailableAssertion)
        || entry.gradingResult.componentResults.some((assertion) => assertion.pass === false && !unavailableAssertion(assertion))))
    const missingComposition = attempts.filter((entry) => !entry.gradingResult?.componentResults
      ?.some((assertion) => assertion.assertion?.metric === 'composition' && typeof assertion.pass === 'boolean')).length
    const unavailableReasons = [...new Set(attempts.flatMap((entry) => providerUnavailable(entry)
      ? [entry.response.error ?? 'Astra response evidence is unavailable.'] : entry.response?.metadata?.astraPreconditionFailure === true
        && typeof entry.response.metadata.astraPreconditionReason === 'string'
        ? [entry.response.metadata.astraPreconditionReason]
        : (entry.gradingResult?.componentResults ?? []).filter(unavailableAssertion)
          .map((assertion) => assertion.reason).filter((reason) => typeof reason === 'string')))]
    const latency = readLatency ? summarizeLatency(attempts) : undefined
    const status = failed || latency?.status === 'fail' ? 'fail'
      : attempts.length !== ATTEMPTS_PER_CASE || passed !== ATTEMPTS_PER_CASE || skipped || unavailable || missingComposition || latency?.status === 'incomplete' ? 'incomplete' : 'pass'
    return { id, family, locale, ...(latency ? { latency } : {}), unavailableReasons, missingComposition, attempts: attempts.length, passed, skipped, unavailable, allAttemptsPass: status }
  })
  const unexpected = results.some((entry) => !descriptors.some((expected) => expected.id === entry.testCase.metadata.id))
  return aggregate(cases, path, unexpected)
}

export function aggregate(cases, path, unexpected = false) {
  const status = cases.some((entry) => entry.allAttemptsPass === 'fail') ? 'fail'
    : unexpected || !cases.length || cases.some((entry) => entry.allAttemptsPass === 'incomplete') ? 'incomplete' : 'pass'
  const groups = [...new Set(cases.map((entry) => `${entry.family}/${entry.locale}`))].map((key) => {
    const members = cases.filter((entry) => `${entry.family}/${entry.locale}` === key)
    return { family: members[0].family, locale: members[0].locale, cases: members.length,
      passed: members.filter((entry) => entry.allAttemptsPass === 'pass').length,
      allAttemptsPass: members.some((entry) => entry.allAttemptsPass === 'fail') ? 'fail'
        : members.some((entry) => entry.allAttemptsPass === 'incomplete') ? 'incomplete' : 'pass' }
  })
  return { status, k: ATTEMPTS_PER_CASE, path, cases, groups }
}

export function writeReport(summary, directory = 'reports') {
  mkdirSync(directory, { recursive: true })
  const markdown = [
    `Astra launch gate: ${summary.gateStatus ?? summary.status}`,
    `Selected cases: ${summary.status}`,
    `Attempts per case (k): ${summary.k}`,
    `Path: ${summary.path}`,
    '',
    '| Case | Family | Locale | Attempts passed | Evidence skipped | Evidence unavailable | Composition missing | pass^k | Attempts |',
    '|---|---|---|---|---|---|---|---|---|',
    ...summary.cases.map((entry) => {
      const evidence = entry.allAttemptsPass === 'fail' ? Array.from({ length: entry.attempts }, (_, index) =>
        `[r${index + 1}](${evidencePath(entry.id, index + 1)})`).join(', ') : ''
      return `| ${entry.id} | ${entry.family} | ${entry.locale} | ${entry.passed}/${entry.attempts} | ${entry.skipped} | ${entry.unavailable} | ${entry.missingComposition} | ${entry.allAttemptsPass} | ${evidence} |`
    }),
    '',
    '| Family | Locale | Cases passing pass^k | pass^k |',
    '|---|---|---|---|',
    ...summary.groups.map((entry) => `| ${entry.family} | ${entry.locale} | ${entry.passed}/${entry.cases} | ${entry.allAttemptsPass} |`),
    '',
    '| Replaced case | Final window | Superseded window | Superseded attempts passed (not counted) | Superseded verdict |',
    '|---|---|---|---|---|',
    ...summary.cases.flatMap((entry) => (entry.superseded ?? []).map((previous) =>
      `| ${entry.id} | ${entry.sourceWindow} | ${previous.sourceWindow} | ${previous.passed}/${previous.attempts} | ${previous.allAttemptsPass} |`)),
    '',
    '| Read case | Median turn ms | Budget ms (exclusive) | Latency |',
    '|---|---|---|---|',
    ...summary.cases.filter((entry) => entry.latency).map((entry) =>
      `| ${entry.id} | ${entry.latency.totalMedianMilliseconds ?? 'missing'} | ${entry.latency.budgetMilliseconds} | ${entry.latency.status} |`),
    '',
    '| Read case | Phase | Median exclusive ms |',
    '|---|---|---|',
    ...summary.cases.flatMap((entry) => Object.entries(entry.latency?.phaseMediansMilliseconds ?? {}).map(([phase, milliseconds]) =>
      `| ${entry.id} | ${phase} | ${milliseconds} |`)),
    '',
    ...summary.cases.filter((entry) => entry.latency?.reason).map((entry) => `${entry.id}: ${entry.latency.reason}`),
    '',
    ...summary.cases.flatMap((entry) => (entry.unavailableReasons ?? []).map((reason) =>
      `${entry.id}: incomplete evidence: ${reason.replace(/[\r\n|]/g, ' ')}`)),
    '',
    'Subset summaries cover selected cases only. Merge all windows before a launch decision.',
    'Incomplete is not a launch pass. PendingConfirmation proves a held proposal, never a persisted write.',
  ].join('\n')
  writeFileSync(`${directory}/summary.json`, `${JSON.stringify(summary, null, 2)}\n`)
  writeFileSync(`${directory}/summary.md`, `${markdown}\n`)
  return markdown
}
