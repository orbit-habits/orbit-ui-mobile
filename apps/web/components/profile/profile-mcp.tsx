'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { buildMcpConfigJson, getMcpEndpointUrl, type McpConfigTab } from '@orbit/shared/utils/advanced-settings'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Caption } from '@/components/kit/words'
import { SentenceScreen } from '@/components/kit/screens'
import { Ways } from '@/components/kit/ways'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { accountEventApiBase } from '@/lib/account-event-api-base'

/** The two ways to connect Orbit to Claude. The button at the bottom copies what the open way needs. */
export function ProfileMcp({ top }: Readonly<{ top: ReactNode }>) {
  const t = useTranslations()
  const endpoint = getMcpEndpointUrl(accountEventApiBase())
  const [tab, setTab] = useState<McpConfigTab>('web')
  const [copy, setCopy] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle')
  const web = tab === 'web'
  const text = web ? endpoint : buildMcpConfigJson(endpoint)
  async function copyText() {
    if (copy === 'copying') return
    setCopy('copying')
    try {
      await navigator.clipboard.writeText(text)
      setCopy('copied')
    } catch {
      setCopy('error')
    }
  }
  const change = (next: McpConfigTab) => { setTab(next); setCopy('idle') }
  return (
    <SentenceScreen
      top={top}
      scene={PROFILE_SCENES.mcp}
      title={t('profile.mcp.title')}
      desk={null}
      sentence={(
        <div data-testid="profile-mcp" className="flex min-w-0 flex-col" style={{ gap: 16, paddingInline: 'var(--screen-margin)' }}>
          <Answers oneLine label={t('orbitMcp.connectionInstructions')} value={tab} onChange={change} options={[{ value: 'web', label: t('orbitMcp.claudeWeb') }, { value: 'code', label: t('orbitMcp.claudeCode') }]} />
          {web ? (
            <>
              <ol className="k-how">{[1, 2, 3, 4].map((step) => <li key={step}>{t(`orbitMcp.webStep${step}`)}</li>)}</ol>
              <p translate="no" className="k-secret">{endpoint}</p>
              <Caption>{t('orbitMcp.webNoApiKey')}</Caption>
            </>
          ) : (
            <>
              <Caption>{t('orbitMcp.configInstructions')}</Caption>
              <pre translate="no" className="k-secret m-0 whitespace-pre-wrap">{text}</pre>
              <Caption>{t('orbitMcp.replaceKey')}</Caption>
            </>
          )}
          <p role="status" className={`m-0 text-sm ${copy === 'error' ? 'text-[var(--status-bad-text)]' : 'text-[var(--fg-2)]'}`}>
            {copy === 'error' ? t(web ? 'orbitMcp.copyError' : 'orbitMcp.configCopyError') : copy === 'copied' ? t('orbitMcp.copied') : ''}
          </p>
          <Ways>
            <PillButton loading={copy === 'copying'} onClick={() => void copyText()}>{t(web ? 'orbitMcp.copy' : 'orbitMcp.copyConfig')}</PillButton>
          </Ways>
        </div>
      )}
    />
  )
}
