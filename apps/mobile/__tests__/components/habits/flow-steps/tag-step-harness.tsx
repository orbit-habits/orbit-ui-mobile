import React from 'react'
import { Text, View } from 'react-native'
import { vi } from 'vitest'
import type { HabitTag } from '@orbit/shared/types/habit'
import { testI18n } from '@/__tests__/support/i18n'
import { StepFrame } from '@/__tests__/support/step-frame'
import { useTagStepView } from '@/components/habits/flow-steps/tag-step'
import { useTagSelection } from '@/hooks/use-tag-selection'

/** The state every tag step test drives through the mocked hooks. */
const tagStepState = vi.hoisted(() => ({
  locale: 'en',
  reducedMotion: false,
  tags: [] as HabitTag[],
  habits: undefined as { title: string; tags: { id: string }[] }[] | undefined,
  habitFilters: [] as unknown[],
  habitOptions: [] as unknown[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  suggest: vi.fn(),
  captureError: vi.fn(),
}))

const translators = vi.hoisted(() => new Map<string, unknown>())
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => {
    if (!translators.has(tagStepState.locale)) translators.set(tagStepState.locale, testI18n.getFixedT(tagStepState.locale))
    return { t: translators.get(tagStepState.locale), i18n: { language: tagStepState.locale } }
  },
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/lib/sentry', () => ({ captureError: tagStepState.captureError }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => tagStepState.reducedMotion }))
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
  useHabits: (filters: unknown, options?: unknown) => {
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
  tagStepState.reducedMotion = false
  tagStepState.tags = []
  tagStepState.habits = undefined
  tagStepState.habitFilters = []
  tagStepState.habitOptions = []
  for (const mock of [tagStepState.create, tagStepState.update, tagStepState.remove, tagStepState.suggest, tagStepState.captureError]) mock.mockReset()
}

/** The habit flow host in small: the real frame, with the view of the tag step. */
export function TagStepHarness({ initialIds = [], title = 'Run', onContinue }: Readonly<{ initialIds?: string[]; title?: string; onContinue: () => void }>) {
  const tags = useTagSelection(initialIds)
  const view = useTagStepView({ tags, title, description: '', open: true, onContinue })
  return (
    <View style={{ flex: 1 }}>
      <Text testID="selected-tags">{tags.selectedTagIds.join(',')}</Text>
      <StepFrame view={view} />
    </View>
  )
}

/** The tag step of an edit: the tags of the habit arrive after the flow opened. */
export function LateTagStepHarness({ arrive, title = 'Run' }: Readonly<{ arrive: string[]; title?: string }>) {
  const tags = useTagSelection([])
  const view = useTagStepView({ tags, title, description: '', open: true, onContinue: () => {} })
  return <View style={{ flex: 1 }}><Text testID="arrive" onPress={() => tags.resetTags(arrive)}>arrive</Text><StepFrame view={view} /></View>
}

export { tagStepState }
