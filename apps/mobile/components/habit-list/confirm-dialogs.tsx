import { createElement, Fragment, useState, type ReactElement, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import {
  createHabitListConfirmDialogs,
  parentPromptMessage,
  parentPromptRowLabel,
} from '@orbit/shared/hooks'
import type { ParentPromptChain } from '@orbit/shared/utils'
import { useSheetTokens } from '@/components/kit/paper'
import { Checkbox } from '@/components/ui/checkbox'
import { PersonalText } from '@/components/ui/personal-text'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'

function AncestorList({
  sheetPrompt,
  open,
  t,
  onSelectParentAncestor,
}: Readonly<{
  sheetPrompt: ParentPromptChain
  open: boolean
  t: (key: string, params?: Record<string, string | number | Date>) => string
  onSelectParentAncestor: (index: number, checked: boolean) => void
}>) {
  const tokens = useSheetTokens()
  return (
    <View style={styles.ancestors}>
      {sheetPrompt.ancestors.map(({ habit, mode }, index) => (
        <View key={habit.id} style={styles.ancestor}>
          <Checkbox
            disabled={!open}
            checked={index < sheetPrompt.selectedCount}
            onChange={(checked) => onSelectParentAncestor(index, checked)}
            label={parentPromptMessage(t, mode, habit.isBadHabit, habit.title)}
          />
          <View style={styles.ancestorLabel}>
            <PersonalText unclamped size="sm" tone="fg1">{habit.title}</PersonalText>
            <Text style={[styles.action, { color: tokens.fg2 }]}>{parentPromptRowLabel(t, mode, habit.isBadHabit)}</Text>
          </View>
        </View>
      ))}
    </View>
  )
}

export const HabitListConfirmDialogs = createHabitListConfirmDialogs<ReactNode, ReactElement>({
  createElement: createElement as Parameters<typeof createHabitListConfirmDialogs<ReactNode, ReactElement>>[0]['createElement'],
  Fragment,
  useState,
  ConfirmSheet: ConfirmSheet as Parameters<typeof createHabitListConfirmDialogs<ReactNode, ReactElement>>[0]['ConfirmSheet'],
  renderAncestorList: (props) => <AncestorList {...props} />,
})

const styles = StyleSheet.create({
  ancestors: { gap: 8 },
  ancestor: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  ancestorLabel: { flex: 1, minWidth: 0, gap: 4, paddingVertical: 8 },
  action: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
})
