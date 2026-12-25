'use client'

import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { CheckCircle, Clock, List, RotateCcw } from '@/components/ui/icons'
import { WIDGET_FEATURES, getWidgetCopy } from '@orbit/shared/utils/advanced-settings'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { FlowScreen } from '@/components/ui/flow-screen'

type TranslationFn = (key: string, params?: Record<string, string | number | Date>) => string

export function WidgetInfoOverlay({
  open,
  onOpenChange,
  t,
}: Readonly<{ open: boolean; onOpenChange: (open: boolean) => void; t: TranslationFn }>) {
  const wide = useIsWideDesktop()
  if (!open) return null
  const copy = getWidgetCopy('web')
  const shows = (
    <div className="lg:pt-4">
      <h3 className="mb-2 font-sans text-[16px] font-medium text-[var(--fg-1)]">
        {t('profile.widgetHow.featuresTitle')}
      </h3>
      <ul className="flex flex-col gap-3 font-sans text-[16px] leading-[1.45] text-[var(--fg-1)]">
        {WIDGET_FEATURES.map((feature) => {
          const iconProps = { size: 16, strokeWidth: 2, className: 'translate-y-[2px] shrink-0 text-[var(--fg-3)]' }
          const icons = {
            checkCircle: <CheckCircle {...iconProps} />,
            clock: <Clock {...iconProps} />,
            list: <List {...iconProps} />,
            rotateCcw: <RotateCcw {...iconProps} />,
          }
          return (
            <li key={feature.textKey} className="flex items-start gap-2">
              {icons[feature.iconKey]}
              <span>{t(feature.textKey)}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )

  return (
    <FlowScreen label={t('profile.widgetQuestion')} onDismiss={() => onOpenChange(false)}>
    <PageScreen top={<TopBar onBack={() => onOpenChange(false)} backLabel={t('common.back')} />} title={t('profile.widgetHow.title')} scene={PROFILE_SCENES.widget} side={wide ? shows : undefined}>
      <div className="flex max-w-[400px] flex-col gap-8 pt-2">
        <div data-scene="sky" aria-hidden="true" className="h-[170px] lg:h-[260px]" />
        <div>
          <ol className="flex flex-col gap-3 font-sans text-[17px] leading-[1.45] text-[var(--fg-1)]">
            {copy.stepKeys.map((stepKey, index) => (
              <li key={stepKey} className="flex gap-2">
                <span className="shrink-0 font-sans font-medium tabular-nums text-[var(--primary-text)]">{index + 1}</span>
                <span>{t(stepKey)}</span>
              </li>
            ))}
          </ol>
        </div>
        {wide ? null : shows}
      </div>
    </PageScreen>
    </FlowScreen>
  )
}
