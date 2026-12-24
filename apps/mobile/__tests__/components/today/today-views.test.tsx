import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActiveView } from '@orbit/shared/stores'
import { TodayViews } from '@/components/today/today-top'
import { i18n } from '@/lib/i18n'
import { press, renderNavigation } from '../ui/navigation-render'
import { __resetTestHostConfig } from '../../../test-mocks/react-native'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}))

function Example({ onChange }: Readonly<{ onChange: (view: ActiveView) => void }>) {
  const [value, setValue] = useState<ActiveView>('today')
  return <TodayViews value={value} onChange={(next) => { setValue(next); onChange(next) }} />
}

describe.each(['en', 'pt-BR'])('TodayViews in %s', (locale) => {
  beforeEach(async () => {
    __resetTestHostConfig()
    await i18n.changeLanguage(locale)
  })

  it('keeps every view natively focusable and selects the view that a press chooses, once', () => {
    const onChange = vi.fn()
    const tree = renderNavigation(<Example onChange={onChange} />)
    const radios = () => tree.hosts().filter((node) => node.props.accessibilityRole === 'tab')
    try {
      expect(tree.hosts().some((node) => node.props.accessibilityRole === 'tablist'
        && node.props.accessibilityLabel === i18n.t('habits.viewsLabel'))).toBe(true)
      expect(radios().map((node) => node.props.focusable !== false)).toEqual([true, true, true])
      for (const index of [1, 2, 0]) {
        press(radios()[index]!)
        expect(radios().map((node) => node.props.accessibilityState?.selected)).toEqual([0, 1, 2].map((candidate) => candidate === index))
      }
      expect(onChange.mock.calls).toEqual([['all'], ['general'], ['today']])
    } finally {
      tree.unmount()
    }
  })
})
