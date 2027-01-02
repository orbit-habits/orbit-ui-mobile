'use client'

import { useEffect, useRef } from 'react'
import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { writeClientCookie } from '@/lib/client-cookie'
import { useAuthStore, useHeldAccountId } from '@/stores/auth-store'

export function useProfileLanguageSync(language: string | null | undefined): void {
  const locale = useLocale()
  const router = useRouter()
  const accountId = useHeldAccountId()
  const authenticated = useAuthStore((state) => state.isAuthenticated)
  const requested = useRef<{ accountId: string; language: string } | null>(null)

  useEffect(() => {
    if (!authenticated || !accountId || !language) {
      requested.current = null
      return
    }

    const previous = requested.current
    if (previous?.accountId === accountId && previous.language === language) return
    if (language === locale && previous?.accountId !== accountId) return

    requested.current = { accountId, language }
    writeClientCookie('i18n_locale', language)
    router.refresh()
  }, [accountId, authenticated, language, locale, router])
}
