'use client'

import { useTranslations } from 'next-intl'
import * as Menu from '@/components/ui/dropdown-menu'
import { PersonalText } from '@/components/ui/personal-text'
import { SignOutQuestion } from '@/components/profile/sign-out-question'
import { useSignOut } from '@/hooks/use-sign-out'

export function SidebarAccount({ account, accountEmail, collapsed }: Readonly<{ account?: string; accountEmail?: string; collapsed: boolean }>) {
  const t = useTranslations()
  const signOut = useSignOut()
  const label = [account, accountEmail].filter(Boolean).join(', ')

  if (!account) return (
    <div data-shell-account="" data-loading="true" aria-hidden="true" className="flex min-h-[var(--touch-min)] flex-col py-2 text-[14px]">
      {collapsed ? null : <>
        <span className="min-h-[1lh]" />
        <span className="min-h-[1lh] text-[12px]" />
      </>}
    </div>
  )

  return <><Menu.Root>
    <div className={`flex min-w-0 items-center ${collapsed ? 'w-[var(--touch-min)]' : ''}`}>
      <Menu.Trigger
        type="button"
        data-shell-account=""
        aria-label={label}
        title={collapsed ? label : undefined}
        className={`press-hit-layer flex flex-1 min-h-[var(--touch-min)] min-w-0 items-center ${collapsed ? 'justify-center' : ''} py-2 text-start text-[14px] font-medium text-[var(--fg-2)] transition-[color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] hover:text-[var(--fg-1)] motion-safe:active:scale-[0.96]`}
      >
        {collapsed ? <span aria-hidden="true" className="text-[16px] text-[var(--fg-2)]">{Array.from(account)[0]?.toLocaleUpperCase()}</span> : null}
        <span className={collapsed ? 'sr-only' : 'flex min-w-0 flex-1 flex-col'}>
          <PersonalText data-shell-account-name="">{account}</PersonalText>
          {accountEmail ? <PersonalText data-shell-account-email="" size="xs" weight={400} tone="fg3">{accountEmail}</PersonalText> : null}
        </span>
      </Menu.Trigger>
    </div>
    <Menu.Content
      presentation="anchored"
      align="start"
      title={label}
      header={<div data-shell-account-menu-header="" className="flex min-w-0 flex-col gap-1 px-3 py-2 text-[14px] text-[var(--fg-1)]">
        <PersonalText weight={500}>{account}</PersonalText>
        {accountEmail ? <PersonalText expanded size="xs" tone="fg3">{accountEmail}</PersonalText> : null}
      </div>}
      items={[{ id: 'signOut', label: t('profile.settingsRows.signOut') }]}
      onSelect={() => void signOut.request()}
    />
  </Menu.Root>
  <SignOutQuestion signOut={signOut} /></>
}
