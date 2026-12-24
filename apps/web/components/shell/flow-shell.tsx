'use client'

import { useRef, type ReactNode } from 'react'
import { ShellScrollerProvider } from './shell-scroller-context'
import { useKeyboardViewport } from '@/hooks/use-keyboard-viewport'
import { ShellWide } from './shell-wide'
import { AppToastHost } from '@/components/ui/app-toast-host'

/** A page with no navigation: `document` scrolls as one text, and `full` gives its height to the flow inside it. */
export function FlowShell({ children, mode }: Readonly<{ children: ReactNode; mode: 'document' | 'full' }>) {
  if (mode === 'full') return <FullFlowShell>{children}</FullFlowShell>
  return (
    <>
      <ShellWide nav={false}>
        <div data-shell="flow" data-flow-mode="document" className="flex min-h-full w-full flex-auto flex-col">{children}</div>
      </ShellWide>
      <AppToastHost placement="page" />
    </>
  )
}

function FullFlowShell({ children }: Readonly<{ children: ReactNode }>) {
  const viewportRef = useRef<HTMLDivElement>(null)
  useKeyboardViewport(viewportRef)
  return <ShellScrollerProvider>
    <div ref={viewportRef} data-shell="flow" data-flow-mode="full" className="h-dvh min-h-dvh w-full overflow-hidden">
      <main className="h-full">{children}</main>
      <AppToastHost placement="page" />
    </div>
  </ShellScrollerProvider>
}
