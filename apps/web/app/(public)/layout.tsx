import { RouteTransitionShell } from '@/components/motion/route-transition-shell'
import { FlowShell } from '@/components/shell/flow-shell'

/** The pages that need no account: the terms, the privacy policy and how to delete an account. */
export default function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <FlowShell mode="document"><RouteTransitionShell>{children}</RouteTransitionShell></FlowShell>
}
