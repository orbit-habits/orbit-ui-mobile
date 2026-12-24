import type { ReactNode } from 'react'

/** Lines that belong together. The space around the group separates it from the next one. */
export function SettingsGroup({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="k-group">{children}</div>
}
