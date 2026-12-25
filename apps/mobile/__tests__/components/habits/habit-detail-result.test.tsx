import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { HabitDetailResultDialog } from '@/components/habits/habit-detail-result'
import { press, renderNavigation } from '../ui/navigation-render'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => values?.date ? `${key}|${values.date}` : key }),
}))

const seeTodayButton = (tree: ReturnType<typeof renderNavigation>) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && node.findAll((child) => child.props.children === 'result.seeToday').length > 0)!

describe('Android habit detail result dialog', () => {
  it('states the new date after an accepted reschedule, and a way to Hoje', () => {
    const onSeeToday = vi.fn()
    const tree = renderNavigation(<HabitDetailResultDialog movedTo="Nov 20" onSeeToday={onSeeToday} onClose={vi.fn()} />)
    const panel = tree.hosts().find((node) => node.props.testID === 'result-dialog')!
    expect(panel.props).toMatchObject({ accessibilityLabel: 'result.title', accessibilityHint: 'result.habit.rescheduled|Nov 20' })
    press(seeTodayButton(tree))
    expect(onSeeToday).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('closes on the back gesture and renders nothing without a result', () => {
    const onClose = vi.fn()
    const tree = renderNavigation(<HabitDetailResultDialog movedTo="Nov 20" onSeeToday={vi.fn()} onClose={onClose} />)
    tree.hosts().find((node) => typeof node.props.onRequestClose === 'function')!.props.onRequestClose!()
    expect(onClose).toHaveBeenCalledTimes(1)
    tree.update(<HabitDetailResultDialog movedTo={null} onSeeToday={vi.fn()} onClose={onClose} />)
    expect(tree.hosts().find((node) => node.props.testID === 'result-dialog')).toBeUndefined()
    tree.unmount()
  })
})
