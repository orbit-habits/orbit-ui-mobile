'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { FEATURE_GUIDE_TABS, getFeatureGuideSectionItems, type FeatureGuideSectionKey } from '@orbit/shared/utils'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, SectionHeading } from '@/components/kit/words'

interface FeatureGuideDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function FeatureGuideDrawer({ open, onOpenChange }: Readonly<FeatureGuideDrawerProps>) {
  const t = useTranslations()
  const [active, setActive] = useState<FeatureGuideSectionKey | null>(null)
  if (!open) return null
  const close = () => { setActive(null); onOpenChange(false) }
  const back = active ? () => setActive(null) : close
  const tab = FEATURE_GUIDE_TABS.find((entry) => entry.key === active)
  const items = getFeatureGuideSectionItems(active, 'web')
  return (
    <PageScreen
      top={<TopBar onBack={back} backLabel={t('common.back')} />}
      title={tab ? `${t('about.featureGuide')}|${t(tab.labelKey)}` : t('onboarding.featureGuide.question')}
      scene={PROFILE_SCENES.page}
    >
      {tab ? (
        <div className="flex min-w-0 flex-col gap-6 pb-6">
          {items.map((item) => (
            <section key={item.titleKey} className="flex flex-col gap-1">
              <SectionHeading>{t(item.titleKey)}</SectionHeading>
              <Caption>{t(item.descKey)}</Caption>
            </section>
          ))}
        </div>
      ) : (
        <div className="k-list min-w-0">
          {FEATURE_GUIDE_TABS.map((entry) => <div key={entry.key} className="k-cell-line"><button type="button" data-scene="cell" className="k-cell k-lead1" onClick={() => setActive(entry.key)}><span className="k-txt"><b>{t(entry.labelKey)}</b></span></button></div>)}
        </div>
      )}
    </PageScreen>
  )
}
