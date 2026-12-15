'use client'

import { useCallback } from 'react'
import { neutralColors } from '@orbit/shared/theme'
import type { TurnstileBridgeStage } from '@orbit/shared/hooks/turnstile-token-core'
import type { SupportedLocale } from '@orbit/shared/types'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { TurnstileWidget } from '@/components/auth/turnstile-widget'

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

export function TurnstileBridge({ siteKey, theme = 'dark', language }: Readonly<{
  siteKey: string
  theme?: 'light' | 'dark'
  language?: SupportedLocale
}>) {
  const postState = useCallback((state: string) => {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ state }))
  }, [])
  const postToken = useCallback((token: string | null) => {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ token }))
  }, [])
  const postFailure = useCallback((failure: Readonly<{ kind: string; code?: string }>) => {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ failure }))
  }, [])
  const postStage = useCallback((stage: TurnstileBridgeStage) => {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ stage }))
  }, [])
  const postTimeout = useCallback(() => {
    window.ReactNativeWebView?.postMessage(JSON.stringify({ timeout: true }))
  }, [])

  return <div style={{ ...resolveWebThemeVariables('orange', theme), height: '100dvh', overflow: 'hidden', display: 'flex',
    flexDirection: 'column', alignItems: 'stretch', backgroundColor: neutralColors[theme].bg, colorScheme: theme }}>
    <TurnstileWidget siteKey={siteKey} theme={theme} language={language} resetKey={0} quiet onToken={postToken} onStateChange={postState} onFailure={postFailure}
      onScriptStage={postStage} onTimeout={postTimeout} />
  </div>
}
