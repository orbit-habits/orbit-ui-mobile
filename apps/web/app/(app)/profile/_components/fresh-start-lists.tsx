'use client'

import { useTranslations } from 'next-intl'

function Half({ title, items, out = false }: Readonly<{ title: string; items: string[]; out?: boolean }>) {
  return (
    <section className="flex min-w-0 flex-col gap-2 sm:flex-1">
      <b className="text-[13px] font-medium" style={{ color: out ? 'var(--primary-text)' : 'var(--fg-3)' }}>{title}</b>
      {items.map((item) => <p key={item} className="m-0 text-[15px] leading-[22px]" style={{ color: out ? 'var(--fg-3)' : 'var(--fg-1)', textDecoration: out ? 'line-through' : undefined }}>{item}</p>)}
    </section>
  )
}

/** What the fresh start deletes and what it keeps, as two plain lists: side by side where each line has its room, and one after the other on a phone. */
export function FreshStartLists({ deletedItems, preservedItems }: Readonly<{ deletedItems: string[]; preservedItems: string[] }>) {
  const t = useTranslations()
  return (
    <div className="flex flex-col gap-6 pt-6 sm:flex-row">
      <Half out title={t('profile.freshStart.willDelete')} items={deletedItems} />
      <Half title={t('profile.freshStart.willKeep')} items={preservedItems} />
    </div>
  )
}
