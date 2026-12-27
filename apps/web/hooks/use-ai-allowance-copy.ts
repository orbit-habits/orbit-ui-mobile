import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createAiAllowanceTranslator } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'

export function useAiAllowanceCopy() {
  const t = useTranslations()
  const locale = useLocale()
  const { profile } = useProfile()
  return useMemo(() => createAiAllowanceTranslator(t, profile, locale), [t, profile, locale])
}
