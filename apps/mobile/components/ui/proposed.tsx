import {
  PROPOSED_RADIUS,
  type ProposedProps,
} from '@orbit/shared/contracts/blocks'
import {
  createTintProposedChildren,
  type ProposedTintAdapter,
  type ProposedTintElementProps,
} from '@orbit/shared/utils'
import { Children, cloneElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, TextInput, type StyleProp, type TextStyle, View } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

type MobileProposedElement = ReactElement<ProposedTintElementProps<ReactNode>>
type MobileProposedTintAdapter = ProposedTintAdapter<ReactNode, MobileProposedElement>

const tintProposedChildren = createTintProposedChildren<ReactNode, MobileProposedElement>({
  isElement: isValidElement,
  mapChildren: (nested, visit) => Children.map(nested, visit),
  cloneWithChildren: (child, nested) => cloneElement(child, { children: nested }),
})

function createTintAdapter(color: string): MobileProposedTintAdapter {
  return {
    wrapText(child) {
      return <Text style={{ color }}>{child}</Text>
    },
    visitElement(child) {
      if (child.type === Fragment) return { kind: 'recurse' }
      if (child.type !== Text && child.type !== TextInput && child.type !== View && child.type !== Pressable) {
        return { kind: 'keep' }
      }
      const style = child.props.style as StyleProp<TextStyle>
      const flattenedStyle = StyleSheet.flatten(style) as TextStyle | undefined
      if (flattenedStyle?.color != null) return { kind: 'keep' }
      if (child.type === Text || child.type === TextInput) {
        return {
          kind: 'replace',
          child: cloneElement(child, { style: [style, { color }] }),
        }
      }
      return { kind: 'recurse' }
    },
  }
}

const mountedAdapter: MobileProposedTintAdapter = {
  wrapText: (child) => child,
  visitElement: (child) => (createTintAdapter('').visitElement(child).kind === 'recurse' ? { kind: 'recurse' } : { kind: 'keep' }),
}

export function Proposed({ proposed, scope, label, children, inset = false, keepMounted = false, appearance }: Readonly<ProposedProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)

  if (!proposed && !keepMounted) return children

  return (
    <View
      accessible={false}
      style={{
        borderRadius: PROPOSED_RADIUS[scope],
        ...(proposed && appearance !== 'plain' && !inset ? { borderColor: tokens.hairlineStrong, borderStyle: 'dashed', borderWidth: 1 } : {}),
      }}
      testID={proposed ? `proposed-${scope}` : undefined}
    >
      {proposed ? <Text
        accessible
        accessibilityLabel={label}
        style={styles.accessibilityLabel}
        testID={`proposed-${scope}-label`}
      >
        {label}
      </Text> : null}
      {tintProposedChildren(children, proposed ? createTintAdapter(tokens.fg3) : mountedAdapter)}
      {proposed && appearance !== 'plain' && inset ? <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        testID={`proposed-${scope}-outline`}
        style={{ position: 'absolute', top: 0, right: -12, bottom: 0, left: -12, borderColor: tokens.hairlineStrong, borderRadius: PROPOSED_RADIUS[scope], borderStyle: 'dashed', borderWidth: 1 }}
      /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  accessibilityLabel: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
  },
})
