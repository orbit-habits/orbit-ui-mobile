'use client'

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { useLocale, useTranslations } from 'next-intl'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { LeadRow } from '@/components/progress/lead-row'
import { ListRow } from '@/components/ui/list-row'
import { ProBadge } from '@/components/ui/pro-badge'
import { useProfile } from '@/hooks/use-profile'
import { observeResize } from '@/lib/shared-resize-observer'
import { useSignOutRequest } from '@/components/shell/kept-checks-notice'
import { getLoadedKeptChecksUi, subscribeKeptChecks } from '@/lib/kept-checks'
import { WorkingMark } from '@/components/ui/toast-marks'
import { buildUpgradeHref } from '@orbit/shared/utils'
import {
  PROFILE_NAV_ITEMS,
  PROFILE_SUBMENUS,
  getProfileNavItemTitleKey,
  getProfileProEntry,
  shouldRedirectProfileNavItem,
} from '@orbit/shared/utils/profile-navigation'

const WidgetInfoOverlay = dynamic(() => import('@/components/advanced/advanced-sections').then((module) => module.WidgetInfoOverlay))
const ReferralDrawer = dynamic(() => import('@/components/referral/referral-drawer').then((module) => module.ReferralDrawer))

const TITLE = '[data-slot="list-row-title"]'

function useTitlesFitTwoColumns(locale: string, rows: number) {
  const grid = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [wrapsAt, setWrapsAt] = useState<string | null>(null)
  useLayoutEffect(() => {
    const element = grid.current
    if (!element) return
    const check = () => {
      const now = Math.round(element.getBoundingClientRect().width)
      setWidth(now)
      if (element.dataset.columns === '1') return
      const wraps = [...element.querySelectorAll(TITLE)].some((title) => title.getBoundingClientRect().height > parseFloat(getComputedStyle(title).lineHeight) * 1.5)
      if (wraps) setWrapsAt(`${now}:${locale}`)
    }
    const stops = [element, ...element.querySelectorAll(TITLE)].map((watched) => observeResize(watched, check))
    return () => { for (const stop of stops) stop() }
  }, [locale, rows])
  return { grid, oneColumn: wrapsAt === `${width}:${locale}` }
}

/** The four places that change Orbit and the plan as large words, and every other way out of the profile as small words in two columns when each label fits on one line, else in one column (`DESIGN.md`, Perfil). */
export function ProfileRows() {
  const t = useTranslations()
  const locale = useLocale()
  const { profile } = useProfile()
  const requestSignOut = useSignOutRequest()
  const signingOut = useSyncExternalStore(subscribeKeptChecks, () => getLoadedKeptChecksUi()?.isSigningOut() ?? false, () => false)
  const [showWidgetInfo, setShowWidgetInfo] = useState(false)
  const [inviteOpener, setInviteOpener] = useState<HTMLElement | null>(null)
  const plan = profile ? getProfileProEntry(profile, (key, values) => t(key, values)) : null
  const more = PROFILE_NAV_ITEMS.flatMap((item) => {
    const redirectsToUpgrade = shouldRedirectProfileNavItem(item, profile)
    const row = (
      <ListRow
        key={item.id}
        textMode="label"
        compact
        chevron={false}
        title={t(getProfileNavItemTitleKey(item, 'web'))}
        trailing={item.proBadge && redirectsToUpgrade ? <ProBadge /> : undefined}
        href={redirectsToUpgrade ? buildUpgradeHref('/profile') : item.route ?? undefined}
        onClick={item.action === 'openWidget' ? () => setShowWidgetInfo(true) : undefined}
      />
    )
    if (item.id === 'wrapped') return [row, <ShareCardEntryButton key="share-progress" />]
    if (item.id === 'calendar-sync') return [row, <ListRow key="invite" textMode="label" compact chevron={false} title={t('referral.drawer.title')} onClick={(event) => setInviteOpener(event.currentTarget)} />]
    return [row]
  })
  const { grid, oneColumn } = useTitlesFitTwoColumns(locale, more.length)
  return (
    <nav aria-label={t('nav.profile')} data-testid="profile-settings-groups" className="flex min-w-0 flex-col" style={{ gap: 24 }}>
      <div data-testid="profile-settings-group-you" className="k-group">
        {PROFILE_SUBMENUS.map((submenu) => <LeadRow key={submenu.id} href={submenu.route} title={t(submenu.labelKey)} />)}
        {plan ? <LeadRow href={plan.href && buildUpgradeHref('/profile')} title={t('upgrade.pitchTitle')} value={plan.value} /> : null}
      </div>
      <div ref={grid} data-testid="profile-settings-group-more" data-columns={oneColumn ? 1 : 2} className={oneColumn ? 'k-duo k-duo-one' : 'k-duo'}>
        {more}
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil signOut controls this label under D42. */}
        <ListRow textMode="label" compact chevron={false} title={t('profile.settingsRows.signOut')} disabled={signingOut} trailing={signingOut ? <WorkingMark /> : undefined} onClick={requestSignOut} />
      </div>
      {inviteOpener ? <ReferralDrawer open opener={inviteOpener} onOpenChange={() => setInviteOpener(null)} /> : null}
      {showWidgetInfo ? <WidgetInfoOverlay open onOpenChange={setShowWidgetInfo} t={t} /> : null}
    </nav>
  )
}
