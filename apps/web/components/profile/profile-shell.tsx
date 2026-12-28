'use client'

import { Suspense, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useAuthStore } from '@/stores/auth-store'

// WHY: Today prefetches this layout through its tab bar, and the rows of the wide side column weigh 13 kB of script there. The server still draws them. https://nextjs.org/docs/app/guides/lazy-loading
// Its own boundary keeps the open page drawn while the rows still load. https://react.dev/reference/react/Suspense
const ProfileRows = dynamic(() => import('@/components/profile/profile-rows').then((module) => module.ProfileRows))

/** In a window of 1024 or more, the open page stands at the left and the rows of the profile at the right, always at the same place. */
export function ProfileShell({ children }: Readonly<{ children: ReactNode }>) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  if (!isAuthenticated) return <div data-testid="profile-shell" className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
  return (
    <div data-testid="profile-shell" className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_min(400px,42%)] lg:items-stretch lg:gap-12 k-profile-shell">
      <aside className="hidden lg:col-start-2 lg:row-start-1 lg:block lg:max-h-full lg:self-center lg:overflow-y-auto"><Suspense fallback={null}><ProfileRows /></Suspense></aside>
      <div data-beside className="flex min-h-0 min-w-0 flex-1 flex-col lg:col-start-1 lg:row-start-1 lg:overflow-y-auto">{children}</div>
    </div>
  )
}
