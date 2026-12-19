import { SPACING } from '@orbit/shared/theme'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sheet } from '@/components/ui/sheet'
import { View } from 'react-native'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { ChevronDown } from '@/components/ui/icons'
import { PersonalText, PressTonedPersonalText, type PersonalTextTypography } from '@/components/ui/personal-text'
import type { SharedValue } from 'react-native-reanimated'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function PersonalTextDetails({ children, typography, lines = 2, iconOnly = false, proposed = false, outset = false, clamped: labelClamped = false }: Readonly<{ children: string; typography?: PersonalTextTypography; lines?: 1 | 2; iconOnly?: boolean; proposed?: boolean; outset?: boolean; clamped?: boolean }>) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [clamped, setClamped] = useState(false)
  const [text, setText] = useState(children)
  if (text !== children) {
    setText(children)
    setClamped(false)
    setExpanded(false)
  }
  const measureClamped = useCallback((next: boolean) => {
    setClamped(next)
    if (!next) setExpanded(false)
  }, [])
  const canDisclose = iconOnly ? labelClamped : clamped
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const content = (interactive: boolean, press?: SharedValue<boolean>) => {
    const defaultTone = proposed ? interactive ? 'fg2' as const : 'fg3' as const : 'fg1' as const
    const drawn = { ...(typography ?? { size: 'sm' as const, weight: 500 as const, leading: 'readable' as const }), tone: typography?.tone ?? defaultTone }
    const text = (extra: { expanded?: boolean; lines?: 1 | 2; onClampedChange?: (next: boolean) => void }) => press && proposed && !typography?.tone
      ? <PressTonedPersonalText {...extra} {...drawn} press={press} downTone="fg2">{children}</PressTonedPersonalText>
      : <PersonalText {...extra} {...drawn}>{children}</PersonalText>
    return <>
    {!iconOnly ? <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0 }}>
      <View accessibilityElementsHidden={expanded} importantForAccessibility={expanded ? 'no-hide-descendants' : 'auto'} style={expanded ? { position: 'absolute', width: '100%', opacity: 0, pointerEvents: 'none' } : undefined}>
        {text({ lines, onClampedChange: measureClamped })}
      </View>
      {expanded ? text({ expanded: true }) : null}
    </View> : null}
    {canDisclose ? <ChevronDown accessible={false} color={tokens.fg2} size={20} strokeWidth={2} style={expanded ? { transform: [{ rotate: '180deg' }] } : undefined} /> : null}
  </>
  }
  const rowStyle = { minHeight: 48, minWidth: 0, marginHorizontal: outset && !iconOnly ? -SPACING.s8 : SPACING.s0, paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s4, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: lines === 1 ? 8 : 12 } as const
  if (iconOnly && !canDisclose && !expanded) return null
  return <View style={iconOnly ? { minWidth: 48, flexShrink: 0 } : { minWidth: 0, width: '100%' }}>
    {canDisclose ? <InsetFocusPressable accessibilityRole="button" accessibilityLabel={iconOnly ? t('common.showFullText', { name: children }) : children} accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} style={({ pressed }) => ({ ...rowStyle, overflow: 'hidden', backgroundColor: pressed || focused || hovered ? tokens.bgHover : 'transparent' })}>
      {({ press }) => content(focused || hovered, press)}
    </InsetFocusPressable> : <View style={rowStyle}>{content(false)}</View>}
    {iconOnly && expanded ? <Sheet title={children} titleMode="typed" onClose={() => setExpanded(false)}><PersonalText expanded size="sm" weight={400} leading="readable" tone="fg1">{children}</PersonalText></Sheet> : null}
  </View>
}
