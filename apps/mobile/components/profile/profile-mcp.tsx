import { useState, type ReactNode } from 'react'
import { Text as NativeText, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useTranslation } from 'react-i18next'
import { buildMcpConfigJson, getMcpEndpointUrl, type McpConfigTab } from '@orbit/shared/utils/advanced-settings'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Caption } from '@/components/kit/words'
import { SentenceScreen } from '@/components/kit/screens'
import { Ways } from '@/components/kit/ways'
import { usePaperTokens } from '@/components/kit/paper'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { Text } from '@/components/ui/text'
import { API_BASE } from '@/lib/api-base'

/** The two ways to connect Orbit to Claude. The button at the bottom copies what the open way needs. */
export function ProfileMcp({ top }: Readonly<{ top: ReactNode }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const endpoint = getMcpEndpointUrl(API_BASE)
  const [tab, setTab] = useState<McpConfigTab>('web')
  const [copy, setCopy] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle')
  const web = tab === 'web'
  const text = web ? endpoint : buildMcpConfigJson(endpoint)
  async function copyText() {
    if (copy === 'copying') return
    setCopy('copying')
    try {
      await Clipboard.setStringAsync(text)
      const copied = await Clipboard.getStringAsync()
      if (copied !== text) throw new Error('Clipboard content mismatch')
      setCopy('copied')
    } catch {
      setCopy('error')
    }
  }
  const change = (next: McpConfigTab) => { setTab(next); setCopy('idle') }
  const secret = { fontFamily: 'GeistMono_500Medium', fontSize: 15, lineHeight: 21, color: tokens.fg1, paddingVertical: 12, borderColor: tokens.hairlineStrong, borderTopWidth: 1.5, borderBottomWidth: 1.5 }
  return (
    <SentenceScreen
      top={top}
      scene={PROFILE_SCENES.mcp}
      title={t('profile.mcp.title')}
      desk={null}
      sentence={(
        <View testID="profile-mcp" style={{ gap: 16 }}>
          <Answers oneLine label={t('orbitMcp.connectionInstructions')} value={tab} onChange={change} options={[{ value: 'web', label: t('orbitMcp.claudeWeb') }, { value: 'code', label: t('orbitMcp.claudeCode') }]} />
          {web ? (
            <>
              <View style={{ gap: 12 }}>
                {[1, 2, 3, 4].map((step) => (
                  <View key={step} style={{ flexDirection: 'row', gap: 8 }}>
                    <Text role="secondary" fit="label" tone="fg3">{step}</Text>
                    <View style={{ flex: 1 }}><Text role="row" fit="prose" tone="fg1">{t(`orbitMcp.webStep${step}`)}</Text></View>
                  </View>
                ))}
              </View>
              <NativeText selectable style={secret}>{endpoint}</NativeText>
              <Caption>{t('orbitMcp.webNoApiKey')}</Caption>
            </>
          ) : (
            <>
              <Caption>{t('orbitMcp.configInstructions')}</Caption>
              <NativeText selectable style={secret}>{text}</NativeText>
              <Caption>{t('orbitMcp.replaceKey')}</Caption>
            </>
          )}
          <Text accessibilityLiveRegion="polite" role="secondary" fit="prose" tone={copy === 'error' ? 'statusBadText' : 'fg2'}>
            {copy === 'error' ? t(web ? 'orbitMcp.copyError' : 'orbitMcp.configCopyError') : copy === 'copied' ? t('orbitMcp.copied') : ''}
          </Text>
          <Ways>
            <PillButton loading={copy === 'copying'} onPress={() => void copyText()}>{t(web ? 'orbitMcp.copy' : 'orbitMcp.copyConfig')}</PillButton>
          </Ways>
        </View>
      )}
    />
  )
}
