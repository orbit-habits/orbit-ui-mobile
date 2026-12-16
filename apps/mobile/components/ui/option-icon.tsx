import type { Check } from '@/components/ui/icons'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export type OptionGlyph = typeof Check

/** The decorative 20px icon of a quick option: a 1.75 stroke in the `fg1` token, the tone of the label. */
export function OptionIcon({ icon: Glyph }: Readonly<{ icon: OptionGlyph }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  return <Glyph size={20} strokeWidth={1.75} color={createTokensV2(currentScheme, currentTheme).fg1} accessible={false} />
}
