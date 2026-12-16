import type { Check } from '@/components/ui/icons'

export type OptionGlyph = typeof Check

/** The decorative 20px icon of a quick option: a 1.75 stroke in the `--fg-1` token, the tone of the label. */
export function OptionIcon({ icon: Glyph }: Readonly<{ icon: OptionGlyph }>) {
  return <Glyph size={20} strokeWidth={1.75} color="var(--fg-1)" aria-hidden="true" />
}
