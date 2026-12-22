const DIRECT_NEXT_STEP: readonly [RegExp, string][] = [
  [/^(?:Quando (?:você )?estiver pront[oa],\s*)?(?:o\s+|seu\s+)?próximo passo é\s+/iu, 'Próximo passo: '],
  [/^(?:When you(?:'re| are) ready,\s*)?(?:your\s+|the\s+)?next step is\s+/iu, 'Next step: '],
]

export function getSummaryFirstSentence(summary: string): string {
  const trimmed = summary.trim()
  const first = trimmed.match(/^.*?[.!?…](?:["'”’])?(?=\s|$)/s)?.[0] ?? trimmed
  if (first.length <= 57) return first
  for (const [preamble, lead] of DIRECT_NEXT_STEP) {
    if (preamble.test(first)) return first.replace(preamble, lead)
  }
  return first
}
