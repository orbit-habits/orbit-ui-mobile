import { describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { RescheduleProposal } from '@/components/habits/reschedule-proposal'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))

const textsOf = (tree: ReactTestRenderer) => tree.root.findAll((node) => String(node.type) === 'Text').map((node) => [node.props.children].flat().join(''))

describe('RescheduleProposal (mobile)', () => {
  it.each([[null, 'Sun, Aug 30'], ['9:00 AM', 'Sun, Aug 30 · 9:00 AM']])('reads the proposed date and time, the schedule, the reason and the disclosure in this order (time %s)', async (timeLabel, when) => {
    let tree!: ReactTestRenderer
    await act(() => {
      tree = create(<RescheduleProposal proposedLabel='Proposed' dateLabel='Sun, Aug 30' timeLabel={timeLabel} scheduleLabel='Every day' rationale='Rationale' disclosure='Disclosure' />)
    })
    expect(textsOf(tree)).toEqual(['Proposed', when, 'Every day', 'Rationale', 'Disclosure'])
    expect(tree.root.findAll((node) => node.props.testID === 'reschedule-proposed-schedule').length).toBeGreaterThan(0)
    await act(() => tree.update(<></>))
  })

  it('leaves out the schedule line when the proposal has no schedule', async () => {
    let tree!: ReactTestRenderer
    await act(() => {
      tree = create(<RescheduleProposal proposedLabel='Proposed' dateLabel='Sun, Aug 30' timeLabel={null} scheduleLabel={null} rationale='Rationale' disclosure='Disclosure' />)
    })
    expect(textsOf(tree)).toEqual(['Proposed', 'Sun, Aug 30', 'Rationale', 'Disclosure'])
    await act(() => tree.update(<></>))
  })
})
