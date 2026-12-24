'use client'

import { AlertTriangle } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import type { ConflictWarning as ConflictWarningType } from '@orbit/shared/types/chat'

interface ConflictWarningProps {
  warning: ConflictWarningType
}

function severityStyle(severity: ConflictWarningType['severity']): {
  className: string
  graphicClassName: string
  ring: string
} {
  switch (severity) {
    case 'HIGH':
      return {
        className: 'text-[var(--status-bad-text)]',
        graphicClassName: 'text-[var(--status-bad)]',
        ring: 'color-mix(in srgb, var(--status-bad) 30%, transparent)',
      }
    case 'MEDIUM':
      return {
        className: 'text-[var(--status-overdue-text)]',
        graphicClassName: 'text-[var(--status-overdue)]',
        ring: 'color-mix(in srgb, var(--status-overdue) 30%, transparent)',
      }
    case 'LOW':
      return {
        className: 'bg-[rgba(var(--primary-rgb),0.10)] text-[var(--fg-1)]',
        graphicClassName: 'text-[var(--primary)]',
        ring: 'rgba(var(--primary-rgb), 0.30)',
      }
    default:
      return {
        className: 'text-[var(--fg-2)]',
        graphicClassName: 'text-[var(--fg-2)]',
        ring: 'var(--hairline)',
      }
  }
}

export function ConflictWarning({ warning }: Readonly<ConflictWarningProps>) {
  const t = useTranslations()
  const severity = severityStyle(warning.severity)

  return (
    <div
      data-severity={warning.severity}
      className={`text-[13px] leading-[1.45] ${severity.className}`}
      style={{ boxShadow: `inset 0 0 0 1px ${severity.ring}` }}
    >
      <p className="font-semibold mb-1 flex items-center gap-1">
        <AlertTriangle className={`size-4 ${severity.graphicClassName}`} />
        {t('chat.conflict.title')}
      </p>
      {warning.conflictingHabits.length > 0 && (
        <ul className="mb-1 flex flex-col gap-1">
          {warning.conflictingHabits.map((habit) => (
            <li key={habit.habitId}>
              <span className="font-semibold">{habit.habitTitle}</span>:{' '}
              {habit.conflictDescription}
            </li>
          ))}
        </ul>
      )}
      {warning.recommendation && (
        <p className="text-xs">{warning.recommendation}</p>
      )}
    </div>
  )
}
