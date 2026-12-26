'use client'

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

function postToApp(message: Readonly<Record<string, unknown>>) {
  try {
    window.ReactNativeWebView?.postMessage(JSON.stringify(message))
  } catch {
    // WHY: iOS takes the message handler away when the person leaves the login, and the late call of the page then throws with nobody to read it https://github.com/react-native-webview/react-native-webview/blob/v14.0.1/apple/RNCWebViewImpl.m#L627
  }
}
const postState = (state: string) => postToApp({ state })
const postToken = (token: string | null) => postToApp({ token })
const postFailure = (failure: Readonly<{ kind: string; code?: string }>) => postToApp({ failure })
const postStage = (stage: TurnstileBridgeStage) => postToApp({ stage })
const postTimeout = () => postToApp({ timeout: true })

export function TurnstileBridge({ siteKey, theme = 'dark', language }: Readonly<{
  siteKey: string
  theme?: 'light' | 'dark'
  language?: SupportedLocale
}>) {
  return <div style={{ ...resolveWebThemeVariables('orange', theme), height: '100dvh', overflow: 'hidden', display: 'flex',
    flexDirection: 'column', alignItems: 'stretch', backgroundColor: neutralColors[theme].bg, colorScheme: theme }}>
    <TurnstileWidget siteKey={siteKey} theme={theme} language={language} resetKey={0} quiet onToken={postToken} onStateChange={postState} onFailure={postFailure}
      onScriptStage={postStage} onTimeout={postTimeout} />
  </div>
}
