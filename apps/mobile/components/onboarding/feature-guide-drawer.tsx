import { useState } from 'react'
import { Platform, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { FEATURE_GUIDE_TABS, getFeatureGuideSectionItems, type FeatureGuideSectionKey } from '@orbit/shared/utils'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, SectionHeading } from '@/components/kit/words'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { LeadRow } from '@/components/progress/lead-row'

interface FeatureGuideDrawerProps {
  open: boolean
  onClose: () => void
}

export function FeatureGuideDrawer({ open, onClose }: Readonly<FeatureGuideDrawerProps>) {
  const { t } = useTranslation()
  const [active, setActive] = useState<FeatureGuideSectionKey | null>(null)
  useOverlayBack(open && active !== null, () => setActive(null))
  if (!open) return null
  const close = () => { setActive(null); onClose() }
  const back = active ? () => setActive(null) : close
  const tab = FEATURE_GUIDE_TABS.find((entry) => entry.key === active)
  const items = getFeatureGuideSectionItems(active, Platform.OS)
  return (
    <PageScreen
      top={<TopBar onBack={back} backLabel={t('common.back')} />}
      title={tab ? `${t('about.featureGuide')}|${t(tab.labelKey)}` : t('onboarding.featureGuide.question')}
      scene={PROFILE_SCENES.page}
      scrollKey={active ?? 'list'}
    >
      {tab ? (
        <View style={{ gap: 24 }}>
          {items.map((item) => (
            <View key={item.titleKey} style={{ gap: 4 }}>
              <SectionHeading>{t(item.titleKey)}</SectionHeading>
              <Caption>{t(item.descKey)}</Caption>
            </View>
          ))}
        </View>
      ) : (
        <View>
          {FEATURE_GUIDE_TABS.map((entry, index) => <LeadRow key={entry.key} index={index} title={t(entry.labelKey)} onPress={() => setActive(entry.key)} />)}
        </View>
      )}
    </PageScreen>
  )
}
