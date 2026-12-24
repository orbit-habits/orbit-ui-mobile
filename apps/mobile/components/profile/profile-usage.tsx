import { useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { Profile } from '@orbit/shared/types/profile'
import { createAstraAllowanceTranslator } from '@orbit/shared/utils'
import { getProfileTrialEndHint } from '@orbit/shared/utils/profile-navigation'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'
import { Caption } from '@/components/kit/words'
import { buildUpgradeHref } from '@/lib/upgrade-route'

/** The AI messages of the period in one line that opens the plan. The numbers stay on this line. The renewal day is in the name of the link for a screen reader. */
export function ProfileUsage({ profile }: Readonly<{ profile: Profile }>) {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const translate = createAstraAllowanceTranslator(t, profile, i18n.language)
  const used = profile.aiMessagesUsed
  const limit = profile.aiMessagesLimit
  const left = Math.max(0, limit - used)
  const spent = limit > 0 && used >= limit
  const manage = profile.hasProAccess && !profile.isTrialActive && !profile.isLifetimePro
  const usage = t('profile.allowance.usage', { used, limit })
  const leftText = t('profile.allowance.left', { count: left })
  const trialHint = getProfileTrialEndHint(profile, i18n.language, t)
  const renewal = profile.aiMessagesPeriod === 'week' ? `${translate('shell.composer.limit.renewal')}. ` : ''
  return (
    <View testID="profile-usage" style={{ gap: 12 }}>
      {profile.isLifetimePro ? <UsageLane value={limit > 0 ? Math.min(1, used / limit) : 0} left={usage} right={leftText} /> : (
        <Press accessibilityRole="link" accessibilityLabel={`${translate('profile.allowance.title')}. ${usage}. ${leftText}. ${renewal}${t(manage ? 'profile.allowance.manageSubscription' : 'profile.allowance.seePro')}`} onPress={() => router.push(buildUpgradeHref('/profile'))} pressScale={0.99} style={styles.link}>
          <UsageLane value={limit > 0 ? Math.min(1, used / limit) : 0} left={usage} right={leftText} />
        </Press>
      )}
      {spent ? <Caption>{translate('profile.allowance.spent')}</Caption> : null}
      {trialHint ? <Caption>{trialHint}</Caption> : null}
    </View>
  )
}

function UsageLane({ value, left, right }: Readonly<{ value: number; left: string; right: string }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('lane')
  return (
    <View style={styles.lane}>
      <View style={[styles.track, { backgroundColor: tokens.bgElev2 }]}>
        <View ref={anchor} collapsable={false} style={[styles.fill, { backgroundColor: tokens.fg1, width: `${Math.round(value * 100)}%`, minWidth: 12 }]} />
      </View>
      <View style={styles.text}>
        <Text style={[kitType.note, { color: tokens.fg3 }]}>{left}</Text>
        <Text style={[kitType.note, { color: tokens.fg3 }]}>{right}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center' },
  lane: { gap: 12 },
  track: { height: 4, borderRadius: 2 },
  fill: { height: 4, borderRadius: 2 },
  text: { flexDirection: 'row', justifyContent: 'space-between' },
})
