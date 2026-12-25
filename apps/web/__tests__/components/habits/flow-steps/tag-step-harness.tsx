import { vi } from 'vitest'
import type { HabitTag } from '@orbit/shared/types/habit'
import { DeskStep } from '@/__tests__/support/desk-step-frame'
import { useTagStepView } from '@/components/habits/flow-steps/tag-step'
import { useTagSelection } from '@/hooks/use-tag-selection'

/** The state every tag step test drives through the mocked hooks. */
const tagStepState = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'pt-BR',
  tags: [] as HabitTag[],
  habits: undefined as { title: string; tags: { id: string }[] }[] | undefined,
  habitFilters: [] as unknown[],
  habitOptions: [] as unknown[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  suggest: vi.fn(),
}))

vi.mock('next-intl', async () => {
  const { createTranslator } = await import('use-intl/core')
  const en = (await import('@orbit/shared/i18n/en.json')).default
  const ptBR = (await import('@orbit/shared/i18n/pt-BR.json')).default
  const translators = {
    en: createTranslator({ locale: 'en', messages: en }) as unknown as (key: string, values?: Record<string, unknown>) => string,
    'pt-BR': createTranslator({ locale: 'pt-BR', messages: ptBR }) as unknown as (key: string, values?: Record<string, unknown>) => string,
  }
  return { useTranslations: () => translators[tagStepState.locale], useLocale: () => tagStepState.locale }
})
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/hooks/use-astra-allowance-copy', () => ({ useAstraAllowanceCopy: () => (key: string) => key }))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: tagStepState.tags }),
  useCreateTag: () => ({ isPending: false, mutateAsync: tagStepState.create }),
  useUpdateTag: () => ({ isPending: false, mutateAsync: tagStepState.update }),
  useDeleteTag: () => ({ isPending: false, mutateAsync: tagStepState.remove }),
  useSuggestTags: () => ({ isPending: false, mutateAsync: tagStepState.suggest }),
}))
const loadedHabits = vi.hoisted(() => new WeakMap<object, { habitsById: Map<string, unknown> }>())
vi.mock('@/hooks/use-habit-queries', () => ({
  useHabits: (filters: unknown, _initialItems?: unknown, options?: unknown) => {
    tagStepState.habitFilters.push(filters)
    tagStepState.habitOptions.push(options)
    const habits = tagStepState.habits
    if (habits && !loadedHabits.has(habits)) loadedHabits.set(habits, { habitsById: new Map(habits.map((habit, index) => [`habit-${index}`, habit])) })
    return { data: habits ? loadedHabits.get(habits) : undefined }
  },
}))

export function buildTags(names: readonly string[]): HabitTag[] {
  return names.map((name, index) => ({ id: `tag-${index}`, name, color: '#7c3aed' }))
}

export function resetTagStepState() {
  tagStepState.locale = 'en'
  tagStepState.tags = []
  tagStepState.habits = undefined
  tagStepState.habitFilters = []
  tagStepState.habitOptions = []
  for (const mock of [tagStepState.create, tagStepState.update, tagStepState.remove, tagStepState.suggest]) mock.mockReset()
}

export function stubMedia(matching: readonly string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matching.some((feature) => query.includes(feature)),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

/** The habit flow host: the sentence screen of the real frame, with the desk of the tag step. */
export function TagStepHarness({ initialIds = [], title = 'Run', onContinue }: Readonly<{ initialIds?: string[]; title?: string; onContinue: () => void }>) {
  const tags = useTagSelection(initialIds)
  const view = useTagStepView({ tags, title, description: '', open: true, onContinue })
  return (
    <>
      <output aria-label="Selected tags">{tags.selectedTagIds.join(',')}</output>
      <DeskStep view={view} />
    </>
  )
}

/** The tag step of an edit: the tags of the habit arrive after the flow opened. */
export function LateTagStepHarness({ arrive, title = 'Run' }: Readonly<{ arrive: string[]; title?: string }>) {
  const tags = useTagSelection([])
  const view = useTagStepView({ tags, title, description: '', open: true, onContinue: () => {} })
  return <><button type="button" onClick={() => tags.resetTags(arrive)}>arrive</button><DeskStep view={view} /></>
}

export { tagStepState }
