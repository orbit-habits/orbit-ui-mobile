import type { ReactNode } from 'react'
import { ProfileShell } from '@/components/profile/profile-shell'

export default function ProfileLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <ProfileShell>{children}</ProfileShell>
}
