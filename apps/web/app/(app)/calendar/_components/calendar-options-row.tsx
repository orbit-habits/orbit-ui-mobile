'use client'

import type { ComponentProps, ReactNode } from 'react'
import { MoreVertical } from '@/components/ui/icons'
import { DestinationHeaderRow, HeaderAppearanceActions } from '@/components/navigation/root-notification-header'

export function CalendarOptionsRow({ children }: Readonly<{ children: ReactNode }>) {
  return <DestinationHeaderRow data-testid="calendar-shell-header">
    {children}
    <HeaderAppearanceActions />
  </DestinationHeaderRow>
}

export function CalendarOptionsButton(props: Readonly<Omit<ComponentProps<'button'>, 'className' | 'type' | 'children'>>) {
  return <button {...props} type="button" className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-0 bg-transparent text-[var(--fg-2)] cursor-pointer transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)]">
    <MoreVertical size={24} strokeWidth={2} aria-hidden="true" />
  </button>
}
