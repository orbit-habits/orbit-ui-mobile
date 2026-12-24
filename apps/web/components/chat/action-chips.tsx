'use client'

import { useTranslations } from 'next-intl'
import { buildActionChipsModel, resolveActionChipText } from '@orbit/shared/chat'
import type { ActionResult } from '@orbit/shared/types/chat'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { BlockFrame } from './block-frame'
import { Button } from '@/components/ui/pill-button'
import { Check } from '@/components/ui/icons'
import { ConflictWarning } from './conflict-warning'

interface ActionChipsProps {
  actions: ActionResult[]
  onChipClick?: (entityId: string, actionType: string) => void
}

export function ActionChips({ actions, onChipClick }: Readonly<ActionChipsProps>) {
  const t = useTranslations()
  const tf = useTranslations('blockFrame')
  const model = buildActionChipsModel(actions, Boolean(onChipClick))
  const rows = model.rows.flatMap((row) => {
    const text = resolveActionChipText(row, { translate: t, has: (key) => t.has(key) })
    return text ? [{ ...row, ...text }] : []
  })
  if (rows.length === 0) return null
  if (model.conflicts.length === 0 && rows.every((row) => row.status !== 'failed')) {
    return <div data-conversation-block="" data-state={model.state} className="grid gap-1">
      <h3 className="sr-only">{t('chat.action.changes')}</h3>
      {rows.map((row) => { const nav = row.navigation; return <div key={row.id} className="cv-made" data-operation-outcome="done">
        <Check aria-hidden="true" size={16} strokeWidth={3} />
        <b>{row.personal ? <PersonalTextDetails outset>{row.label}</PersonalTextDetails> : row.label}</b>
        <span className="sr-only">{tf('status.done')}</span>
        {nav.navigable ? <Button size="sm" variant="ghost" onClick={() => onChipClick?.(nav.entityId, nav.actionType)}>{t('chat.action.open')}</Button> : null}
      </div> })}
    </div>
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
      body={model.conflicts.length > 0 ? <div className="flex flex-col gap-3">{model.conflicts.map((conflict) => (
        <ConflictWarning key={conflict.key} warning={conflict.warning} />
      ))}</div> : undefined}
    />
  )
}
