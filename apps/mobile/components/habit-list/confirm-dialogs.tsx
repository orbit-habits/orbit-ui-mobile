import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import {
  createUseParentPromptSheet,
  deleteHabitConfirmMessage,
  parentPromptMessage,
  parentPromptRowLabel,
  type HabitListConfirmDialogsProps,
} from '@orbit/shared/hooks'
import { useSheetTokens } from '@/components/kit/paper'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { PersonalText } from '@/components/ui/personal-text'

const useParentPromptSheet = createUseParentPromptSheet(useState)

function ParentPromptConfirmation(
  props: Readonly<Pick<HabitListConfirmDialogsProps, 't' | 'parentPrompt' | 'onSelectParentAncestor' | 'onConfirmParent' | 'onCancelParent'>>,
) {
  const tokens = useSheetTokens()
  const { sheetPrompt, sheetKey, showAncestors, sheetProps } = useParentPromptSheet(props)
  return (
    <ConfirmSheet key={sheetKey} {...sheetProps}>
      {showAncestors && sheetPrompt ? (
        <View style={styles.ancestors}>
          {sheetPrompt.ancestors.map(({ habit, mode }, index) => (
            <View key={habit.id} style={styles.ancestor}>
              <Checkbox
                disabled={!sheetProps.open}
                checked={index < sheetPrompt.selectedCount}
                onChange={(checked) => props.onSelectParentAncestor(index, checked)}
                label={parentPromptMessage(props.t, mode, habit.isBadHabit, habit.title)}
              />
              <View style={styles.ancestorLabel}>
                <PersonalText unclamped size="sm" tone="fg1">{habit.title}</PersonalText>
                <Text style={[styles.action, { color: tokens.fg2 }]}>{parentPromptRowLabel(props.t, mode, habit.isBadHabit)}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </ConfirmSheet>
  )
}

export function HabitListConfirmDialogs(props: Readonly<HabitListConfirmDialogsProps>) {
  const { t } = props
  return (
    <>
      <ConfirmSheet open={props.duplicateHabitName !== null} quickOptions title={t('habits.duplicateConfirmTitle')} message={t('habits.duplicateConfirmMessage', { name: props.duplicateHabitName ?? '' })} confirmLabel={t('habits.duplicateConfirm')} onCancel={props.onCancelDuplicate} onConfirm={props.onConfirmDuplicate} />
      <ParentPromptConfirmation t={t} parentPrompt={props.parentPrompt} onSelectParentAncestor={props.onSelectParentAncestor} onConfirmParent={props.onConfirmParent} onCancelParent={props.onCancelParent} />
      <ConfirmSheet
        open={props.showDeleteConfirm}
        title={t('habits.deleteConfirmTitle')}
        message={deleteHabitConfirmMessage(t, props.deleteHabitName, props.deleteDescendantCount)}
        confirmLabel={t('habits.deleteHabit')}
        destructive
        confirmImmediately
        loading={props.deletePending}
        onCancel={props.onCancelDelete}
        onCloseComplete={props.onDeleteClosed}
        onConfirm={props.onConfirmDelete}
      />
    </>
  )
}

const styles = StyleSheet.create({
  ancestors: { gap: 8 },
  ancestor: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  ancestorLabel: { flex: 1, minWidth: 0, gap: 4, paddingVertical: 8 },
  action: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
})
