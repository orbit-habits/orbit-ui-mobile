import { useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { WidgetInfoSheet } from '@/components/profile/advanced-sections'
import { LeadRow } from '@/components/progress/lead-row'
import { ReferralDrawer } from '@/components/referral/referral-drawer'
import { ListRow } from '@/components/ui/list-row'
import { ProBadge } from '@/components/ui/pro-badge'
import { useLogout } from '@/hooks/use-logout'
import { useProfile } from '@/hooks/use-profile'
import { buildUpgradeHref } from '@/lib/upgrade-route'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import {
  PROFILE_NAV_ITEMS,
  PROFILE_SUBMENUS,
  getProfileNavItemTitleKey,
  getProfileProEntry,
  shouldRedirectProfileNavItem,
} from '@orbit/shared/utils/profile-navigation'

/** The four places that change Orbit and the plan as large words, and every other way out of the profile as small words in two columns. */
export function ProfileRows() {
  const { t } = useTranslation()
  const router = useRouter()
  const logout = useLogout()
  const { profile } = useProfile()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [showWidgetInfo, setShowWidgetInfo] = useState(false)
  const [showInvite, setShowInvite] = useState(false)
  const plan = profile ? getProfileProEntry(profile, (key, values) => t(key, values)) : null
  const cell = (key: string, row: React.ReactNode) => <View key={key} style={styles.cell}>{row}</View>
  const more = PROFILE_NAV_ITEMS.flatMap((item) => {
    const redirectsToUpgrade = shouldRedirectProfileNavItem(item, profile)
    const row = cell(item.id, (
      <ListRow
        textMode="label"
        compact
        chevron={false}
        title={t(getProfileNavItemTitleKey(item, Platform.OS))}
        trailing={item.proBadge && redirectsToUpgrade ? <ProBadge alwaysVisible /> : undefined}
        onClick={() => {
          if (item.action === 'openWidget') return setShowWidgetInfo(true)
          router.push(redirectsToUpgrade ? buildUpgradeHref('/profile') : item.route)
        }}
      />
    ))
    return item.id === 'wrapped'
      ? [row, cell('share-progress', <ShareCardEntryButton />), cell('invite', <ListRow textMode="label" compact chevron={false} title={t('referral.drawer.title')} onClick={() => setShowInvite(true)} />)]
      : [row]
  })
  return (
    <View testID="profile-settings-groups" style={styles.groups}>
      <View testID="profile-settings-group-you">
        {PROFILE_SUBMENUS.map((submenu, index) => <LeadRow key={submenu.id} index={index} title={t(submenu.labelKey)} onPress={() => router.push(submenu.route)} />)}
        {plan ? <LeadRow index={PROFILE_SUBMENUS.length} title={t('upgrade.pitchTitle')} value={plan.value} onPress={plan.href ? () => router.push(buildUpgradeHref('/profile')) : undefined} /> : null}
      </View>
      <View testID="profile-settings-group-more" style={styles.duo}>
        {more}
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil signOut controls this label under D42. */}
        {cell('sign-out', <ListRow textMode="label" compact chevron={false} title={t('profile.settingsRows.signOut')} onClick={() => void logout()} />)}
      </View>
      <ReferralDrawer open={showInvite} onClose={() => setShowInvite(false)} />
      <WidgetInfoSheet open={showWidgetInfo} onClose={() => setShowWidgetInfo(false)} t={t} tokens={tokens} />
    </View>
  )
}

const styles = StyleSheet.create({
  groups: { gap: 24 },
  duo: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  cell: { width: '47%', flexGrow: 1 },
})
