import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { createAiAllowanceTranslator } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'

export function useAiAllowanceCopy() {
  const { t, i18n } = useTranslation()
  const { profile } = useProfile()
  return useMemo(() => createAiAllowanceTranslator(t, profile, i18n.language), [t, profile, i18n.language])
}
