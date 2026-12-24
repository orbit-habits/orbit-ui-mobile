import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'

/** The sentence screen of the guided flow with the desk of one step: the question, the note, the answers, the free part and the ways. */
export function DeskStep({ view, sentence = 'I want to read' }: Readonly<{ view: FlowStepView; sentence?: string }>) {
  const ways = view.primary || view.secondary ? <>
    {view.primary ? <PillButton loading={view.primary.loading} disabled={view.primary.disabled} onClick={view.primary.onPress}>{view.primary.label}</PillButton> : null}
    {view.secondary ? <PillButton variant="ghost" onClick={view.secondary.onPress}>{view.secondary.label}</PillButton> : null}
  </> : null
  return (
    <SentenceScreen
      scene={{ act: 'perch', options: { target: 'title', x: 0.2, size: 1.3 } }}
      sentence={<><h1 className="sr-only" tabIndex={-1}>{view.question}</h1><p data-scene="sentence" className="k-say">{sentence}</p></>}
      desk={<Desk note={view.line ?? undefined} ways={ways}>{view.options}{view.free}</Desk>}
    />
  )
}
