import { attemptPasses } from './evidence.mjs'

// The assertion of the bulk proof reads the verdicts that the attempt recorded from its evidence. An output without a
// verdict fails.
export function bulkOutcome(output) {
  const reasons = [...output?.verdict?.reasons ?? [], ...output?.readbackVerdict?.reasons ?? []]
  if (!output?.verdict) reasons.push('The attempt recorded no verdict.')
  const pass = attemptPasses(output ?? {})
  return { pass, score: pass ? 1 : 0, reason: reasons.join(' ') || 'The preview and the readback hold.' }
}
