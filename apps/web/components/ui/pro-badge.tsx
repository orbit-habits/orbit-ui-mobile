'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Text } from '@/components/ui/text'
import { useProfile } from '@/hooks/use-profile'

interface ProBadgeProps {
  variant?: 'solid' | 'outline'
  alwaysVisible?: boolean
  label?: string
}

export function ProBadge({ alwaysVisible = false, label, variant = 'solid' }: Readonly<ProBadgeProps>) {
  const t = useTranslations()
  const { profile } = useProfile()

  const isTrialActive = profile?.isTrialActive ?? false
  const hasProAccess = profile?.hasProAccess ?? false

  const shouldRender = alwaysVisible || isTrialActive || hasProAccess
  if (!shouldRender) return null

  const badgeLabel = label ?? (isTrialActive ? t('trial.proBadge') : t('common.proBadge'))

  return <Badge variant={variant}><Text role="meta" fit="label" tone={variant === 'solid' ? 'fg1' : 'fg2'}>{badgeLabel}</Text></Badge>
}
