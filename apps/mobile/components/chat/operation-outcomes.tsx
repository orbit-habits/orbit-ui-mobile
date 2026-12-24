import { useTranslation } from 'react-i18next'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import type { AgentOperationOutcome } from '@orbit/shared/utils'
import { getAgentOperationLabelKey, getAgentOperationCopyKeys } from '@orbit/shared/utils'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { BlockFrame } from './block-frame'
import { Button } from '@/components/ui/pill-button'
import { Text, View } from 'react-native'
import { Check } from '@/components/ui/icons'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function OperationOutcomes({ outcomes }: Readonly<{ outcomes: readonly AgentOperationOutcome[] }>) {
  const { t } = useTranslation()
  const navigate = useChatNavigation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <>{outcomes.map((outcome) => {
    const copy = getAgentOperationCopyKeys(outcome)
    const failed = outcome.status === 'Failed'
    const policy = outcome.status === 'UnsupportedByPolicy'
    const key = getAgentOperationLabelKey(outcome.source)
    const name = outcome.target ?? (key ? t(key) : t('chat.operation.unknown'))
    if (outcome.status === 'Succeeded') return <View key={outcome.id} testID="operation-outcome-done" accessible accessibilityLabel={`${name}: ${t(copy.statusKey)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28 }}><Check size={16} strokeWidth={3} color={tokens.primaryText} /><Text style={{ flex: 1, color: tokens.fg1, fontFamily: 'Geist_500Medium', fontSize: 17 }}>{name}<Text style={{ color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 13 }}>{`  ${t(copy.statusKey)}`}</Text></Text></View>
    return <BlockFrame key={outcome.id} state={failed ? 'partiallyFailed' : 'resting'} title={t(copy.titleKey)} items={[{ id: outcome.id, label: outcome.target ? <PersonalTextDetails outset>{name}</PersonalTextDetails> : name, wrapLabel: Boolean(outcome.target), meta: t(copy.statusKey), status: failed ? 'failed' : undefined }]} actions={policy ? <Button size="sm" variant="ghost" onClick={() => navigate('/profile')}>{t('chat.operation.openProfile')}</Button> : undefined} />
  })}</>
}
