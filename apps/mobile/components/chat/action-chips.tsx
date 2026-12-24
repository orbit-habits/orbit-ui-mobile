import { Text, View } from 'react-native'
import { usePaperTokens } from '@/components/kit/paper'
import { Check } from '@/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { buildActionChipsModel, resolveActionChipText } from '@orbit/shared/chat'
import type { ActionResult } from '@orbit/shared/types/chat'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { BlockFrame } from './block-frame'
import { Button } from '@/components/ui/pill-button'
import { ConflictWarning } from './conflict-warning'

interface ActionChipsProps {
  actions: ActionResult[]
  onChipClick?: (entityId: string, actionType: string) => void
}

export function ActionChips({ actions, onChipClick }: Readonly<ActionChipsProps>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  const model = buildActionChipsModel(actions, Boolean(onChipClick))
  const rows = model.rows.flatMap((row) => {
    const text = resolveActionChipText(row, { translate: t, has: (key) => i18n.exists(key) })
    return text ? [{ ...row, ...text }] : []
  })
  if (rows.length === 0) return null
  if (model.conflicts.length === 0 && rows.every((row) => row.status !== 'failed')) {
    return <View style={{ gap: 4 }}>
      {rows.map((row) => { const nav = row.navigation; return <View key={row.id} testID="operation-outcome-done" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 }}>
        <Check size={16} strokeWidth={3} color={tokens.primaryText} />
        <Text style={{ flex: 1, color: tokens.fg1, fontFamily: 'Geist_500Medium', fontSize: 17 }}>{row.personal ? <PersonalTextDetails outset>{row.label}</PersonalTextDetails> : row.label}</Text>
        {nav.navigable ? <Button size="sm" variant="ghost" onClick={() => onChipClick?.(nav.entityId, nav.actionType)}>{t('chat.action.open')}</Button> : null}
      </View> })}
    </View>
  }

  return (
    <BlockFrame
      state={model.state}
      title={t('chat.action.changes')}
      items={rows.map((row) => {
        const navigation = row.navigation
        return {
          id: row.id,
          label: row.personal ? <PersonalTextDetails outset>{row.label}</PersonalTextDetails> : row.label,
          wrapLabel: row.wrapLabel,
          meta: row.status === 'failed' ? t('chat.operation.status.Failed') : undefined,
          status: row.status,
          control: navigation.navigable ? (
            <Button size="sm" variant="ghost" onClick={() => onChipClick?.(navigation.entityId, navigation.actionType)}>
              {t('chat.action.open')}
            </Button>
          ) : undefined,
        }
      })}
      body={model.conflicts.length > 0 ? <View style={{ gap: 12 }}>{model.conflicts.map((conflict) => (
        <ConflictWarning key={conflict.key} warning={conflict.warning} />
      ))}</View> : undefined}
    />
  )
}
