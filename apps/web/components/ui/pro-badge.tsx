'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Text } from '@/components/ui/text'
import { useProfile } from '@/hooks/use-profile'

export function ProBadge() {
  const t = useTranslations()
  const { profile } = useProfile()

  return <Badge><Text role="num" fit="label" tone="fg1">{profile?.isTrialActive ? t('trial.proBadge') : t('common.proBadge')}</Text></Badge>
}
