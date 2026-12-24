'use client'

import type { ReactNode } from 'react'
import { ProfileRows } from '@/components/profile/profile-rows'
import { useAuthStore } from '@/stores/auth-store'

/** In a window of 1024 or more, the open page stands at the left and the rows of the profile at the right, always at the same place. */
export function ProfileShell({ children }: Readonly<{ children: ReactNode }>) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  if (!isAuthenticated) return <div data-testid="profile-shell" className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
  return (
    <div data-testid="profile-shell" className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_min(400px,42%)] lg:items-stretch lg:gap-12 lg:pe-16">
      <aside className="hidden lg:col-start-2 lg:row-start-1 lg:block lg:max-h-full lg:self-center lg:overflow-y-auto"><ProfileRows /></aside>
      <div data-beside className="flex min-h-0 min-w-0 flex-1 flex-col lg:col-start-1 lg:row-start-1 lg:overflow-y-auto">{children}</div>
    </div>
  )
}
