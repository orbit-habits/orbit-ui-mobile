import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TodayDayRow } from '@/components/today/today-top'
import { i18n } from '@/lib/i18n'
import { press, renderNavigation } from '../ui/navigation-render'
import { __resetTestHostConfig } from '../../../test-mocks/react-native'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}))

const labels = { previousLabel: 'Previous day', goToTodayLabel: 'Go to today', nextLabel: 'Next day' }

function renderRow(overrides: Partial<Parameters<typeof TodayDayRow>[0]['date']> = {}) {
  const calls = { previous: vi.fn(), today: vi.fn(), next: vi.fn() }
  const tree = renderNavigation(<TodayDayRow
    date={{ dayName: 'Wednesday', numericDate: '8 April', rowDate: { weekday: '', date: '8 April' }, isTodaySelected: false, nextDisabled: false, ...labels, onGoToPreviousDay: calls.previous, onGoToToday: calls.today, onGoToNextDay: calls.next, ...overrides }}
    progressLabel="1 of 3" menu={null} />)
  const byLabel = (text: string) => tree.hosts().find((node) => String(node.props.accessibilityLabel ?? '').includes(text))
  return { calls, byLabel }
}

describe('TodayDayRow on the phone', () => {
  beforeEach(async () => { __resetTestHostConfig(); await i18n.changeLanguage('en') })

  it.each([false, true])('returns through the date label only when away from today, today=%s', (isTodaySelected) => {
    const { calls, byLabel } = renderRow({ isTodaySelected })
    const date = byLabel('8 April')!
    expect(date.props.accessibilityState).toEqual({ disabled: isTodaySelected })
    if (!isTodaySelected) expect(String(date.props.accessibilityLabel)).toContain(labels.goToTodayLabel)
    press(date)
    expect(calls.today).toHaveBeenCalledTimes(isTodaySelected ? 0 : 1)
  })

  it('moves one day before and after, and stops at the last loggable day', () => {
    const { calls, byLabel } = renderRow({ nextDisabled: true })
    press(byLabel(labels.previousLabel)!)
    expect(calls.previous).toHaveBeenCalledOnce()
    press(byLabel(labels.nextLabel)!)
    expect(calls.next).not.toHaveBeenCalled()
  })
})
