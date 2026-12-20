import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { motionLayerTiming } from '@orbit/shared/theme'
import { QuestionFlow } from '@/components/ui/question-flow'

vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn() }))

function stubMedia(matching: readonly string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matching.some((feature) => query.includes(feature)),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function Flow({ stepKey, direction = 1 }: Readonly<{ stepKey: string; direction?: 1 | -1 }>) {
  return <QuestionFlow flow="habit_create" question="Quando?" line={null} stepKey={stepKey} direction={direction}
    position={1} total={2} progressLabel="Passo 1 de 2" backLabel="Voltar" closeLabel="Fechar" onClose={vi.fn()} />
}

const step = () => document.querySelector<HTMLElement>('[data-step-duration]')!

afterEach(() => vi.unstubAllGlobals())

describe('the travel of a step of the flow frame', () => {
  it.each([
    ['a phone', [], 1],
    ['a phone, on the way back', [], -1],
    ['a small tablet', ['min-width: 640px'], 1],
  ] as const)('starts the new step one short shift from its place on %s', (_screen, media, direction) => {
    stubMedia(media)
    const { rerender } = render(<Flow stepKey="when" />)
    rerender(<Flow stepKey="time" direction={direction} />)
    expect(step().style.transform).toBe(`translateX(${direction * motionLayerTiming.routeShift}px)`)
    expect(step().style.opacity).toBe('0')
  })
})
