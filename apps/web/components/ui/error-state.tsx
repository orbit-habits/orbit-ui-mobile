'use client'

import type { ErrorStateProps } from '@orbit/shared/contracts/feedback'
import { Ways } from '@/components/kit/ways'
import { OfflineMoment } from '@/components/pro/offline-moment'
import { useOffline } from '@/hooks/use-offline'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { ShellCentredRegion } from '@/components/shell/shell-centred-region'

function FullSurfaceMascot() {
  return <span className="k-state-orbit"><OrbitMascot size={useStateMascotSize()} /></span>
}

/** A part that did not load: what happened, in the caller's words, and the way to try again. */
export function ErrorState({ message, action, fullSurface = false }: Readonly<ErrorStateProps>) {
  const { isOnline } = useOffline()
  if (fullSurface && !isOnline) return <OfflineMoment action={action} />
  const surface = (
    <div className="k-state" role="alert" aria-live="polite" aria-atomic="true" data-error-state="">
      {fullSurface ? <FullSurfaceMascot /> : null}
      <div className="k-ask"><p className="k-lead">{message}</p></div>
      {action ? <Ways>{action}</Ways> : null}
    </div>
  )
  return fullSurface ? <ShellCentredRegion>{surface}</ShellCentredRegion> : surface
}
