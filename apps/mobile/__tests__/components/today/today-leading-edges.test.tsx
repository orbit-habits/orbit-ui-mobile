import { afterEach, describe, expect, it, vi } from 'vitest'
import { View } from 'react-native'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import messages from '@orbit/shared/i18n/pt-BR.json'
import { isSmallScreen, SCREEN_MARGIN } from '@orbit/shared/theme'
import { formatAPIDate, formatLocaleDayMonth } from '@orbit/shared/utils'
import { TodayAstra } from '@/components/today/today-astra'
import { TodayDayRow, TodayListMenu, TodayTop } from '@/components/today/today-top'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __setWindowDimensions } from '../../../test-mocks/react-native'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
const { act, create } = TestRenderer

vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const { default: ICUCommonJs } = await import('i18next-icu/cjs')
  const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
  const { default: messages } = await import('@orbit/shared/i18n/pt-BR.json')
  const i18n = createInstance()
  await i18n.use(ICU).init({ lng: 'pt-BR', resources: { 'pt-BR': { translation: messages } } })
  return { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) }
})

vi.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ navigate: vi.fn(), push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: null }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('@/hooks/use-proactive-item', () => ({
  useProactiveItem: () => ({ item: createMockProactiveItem({ text: 'Sua rotina mudou. Vamos conversar?' }), openItem: vi.fn() }),
}))

const noop = () => {}
const date = {
  dayName: 'Quarta-feira', numericDate: formatLocaleDayMonth('2026-09-30', 'pt-BR'), rowDate: { weekday: '', date: formatLocaleDayMonth('2026-09-30', 'pt-BR') }, isTodaySelected: true, isTomorrow: false, nextDisabled: false,
  previousLabel: 'Dia anterior', nextLabel: 'Próximo dia', goToTodayLabel: 'Hoje', onGoToPreviousDay: noop, onGoToToday: noop, onGoToNextDay: noop,
}
const menu = (
  <TodayListMenu moreLabel="Opções da lista" menuHeading="Opções" selectLabel="Selecionar" collapseLabel="Recolher" allCollapsed={false} refreshLabel="Atualizar"
    completedLabel="Mostrar concluídos" showCompleted isFetching={false} onToggleSelect={noop} onToggleCollapse={noop} onRefresh={noop} onToggleCompleted={noop} />
)

afterEach(() => __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 }))

describe('the top of Hoje on Android', () => {
  it.each([360, 412].flatMap((width) => [1, 2].map((fontScale) => ({ width, fontScale }))))(
    'keeps the views, the tools, the Orbit line and the day row in view, 44 points or more, inside the margin and apart, at $width dp and text scale $fontScale', async ({ width, fontScale }) => {
      __setWindowDimensions({ width, height: 640, scale: 1, fontScale })
      let renderer!: ReturnType<typeof create> & { toJSON: () => never; unmount: () => void }
      await act(() => {
        renderer = create(<View style={{ width }}>
          <TodayTop view="today" onChangeView={noop} onSearch={noop} />
          <View style={{ paddingHorizontal: 16 }}><TodayAstra today={formatAPIDate(new Date())} isTodaySelected suppressed={false} /></View>
          <TodayDayRow date={date} progressLabel="1 de 3" menu={menu} />
        </View>) as typeof renderer
      })
      try {
        const controls = controlBoxes(renderer.toJSON(), width, { fontScale })
        const names = controls.map((control) => control.name)
        for (const name of ['Dia anterior', 'Próximo dia', messages.nav.search, 'Opções da lista']) expect(names, name).toContain(name)
        expect(names.some((name) => name.includes('Sua rotina mudou')), 'the Orbit line is a control').toBe(true)
        const found = controlProblems(controls, { width, top: 0, bottom: 640 })
        expect(found, found.join(' | ')).toEqual([])
        const margin = isSmallScreen(width, 640) ? SCREEN_MARGIN.small : SCREEN_MARGIN.phone
        const ICON_INSET = 12
        for (const control of controls) {
          expect(control.left, `${control.name} starts inside the window`).toBeGreaterThanOrEqual(0)
          expect(control.right, `${control.name} ends inside the window`).toBeLessThanOrEqual(width)
          const icon = control.right - control.left <= 44.5
          const reach = icon ? ICON_INSET : 12
          expect(control.left + reach, `${control.name} starts inside the page margin`).toBeGreaterThanOrEqual(icon ? margin : 12)
          expect(control.right - reach, `${control.name} ends inside the page margin`).toBeLessThanOrEqual(width - (icon ? margin : 12))
        }
      } finally { await act(() => { renderer.unmount() }) }
    })
})
