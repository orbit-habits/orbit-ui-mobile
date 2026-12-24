import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchEmpty } from '@/components/search/search-results'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { testI18n as i18n } from '@/__tests__/support/i18n'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', async (importOriginal) => {
  const { testI18n } = await import('@/__tests__/support/i18n')
  const actual = await importOriginal<typeof import('react-i18next')>()
  return { ...actual, Trans: (props: Parameters<typeof actual.Trans>[0]) => actual.Trans({ ...props, i18n: testI18n }), useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }) }
})

afterEach(async () => { await i18n.changeLanguage('en') })

describe('habit search empty state action', () => {
  it.each((['en', 'pt-BR'] as const).flatMap((locale) => (['clear', 'create'] as const).flatMap((action) => [360, 412].map((width) => ({ locale, action, width })))))(
    'shows the $action action in view, 44 points or more, and on the left edge of the words, in $locale at $width', async ({ locale, action, width }) => {
      await i18n.changeLanguage(locale)
      let tree!: ReactTestRenderer
      await act(() => { tree = create(<SearchEmpty query="indinero" onCreate={vi.fn()} onClearSearch={action === 'clear' ? vi.fn() : undefined} />) })
      try {
        const controls = controlBoxes((tree as unknown as { toJSON: () => never }).toJSON(), width)
        const label = i18n.t(action === 'clear' ? 'common.clear' : 'habits.search.create')
        expect(controls.map((control) => control.name)).toEqual([label])
        const found = controlProblems(controls, { width, top: 0, bottom: 640 })
        expect(found, found.join(' | ')).toEqual([])
        expect(controls[0]!.left, 'the action starts where the words start').toBe(0)
      } finally { await act(() => tree.unmount()) }
    })
})
