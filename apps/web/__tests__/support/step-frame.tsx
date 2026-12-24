import { useId } from 'react'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { PillButton } from '@/components/ui/pill-button'

/** One step of the guided habit flow in the smallest frame: the question, the Orbit line, the answers, the free part and the ways. */
export function StepFrame({ view, onBack }: Readonly<{ view: FlowStepView; onBack?: () => void }>) {
  const lineId = useId()
  return (
    <section data-step={view.stepKey}>
      <button type="button" aria-label="Voltar" onClick={view.onBack ?? onBack} />
      <h1 tabIndex={-1} aria-describedby={view.line ? lineId : undefined}>{view.question}</h1>
      {view.line ? <p id={lineId}>{view.line}</p> : null}
      {view.options}
      {view.free}
      {view.primary ? <PillButton loading={view.primary.loading} disabled={view.primary.disabled} hint={view.primary.hint} onClick={view.primary.onPress}>{view.primary.label}</PillButton> : null}
      {view.secondary ? <PillButton variant="ghost" onClick={view.secondary.onPress}>{view.secondary.label}</PillButton> : null}
      {view.footer}
    </section>
  )
}
