import type { ReactNode } from 'react'

export function CalendarHeaderGroup({ children }: Readonly<{ children: ReactNode }>) {
  return <div data-testid="calendar-header-group" className="flex flex-col gap-4 pt-3 pb-6">{children}</div>
}

export function CalendarViewRow({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="px-4">{children}</div>
}
