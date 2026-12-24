import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface OverlayGuard {
  name: string
  sourcePath: string
  mount: RegExp
  firstLine: string
}

const overlays: OverlayGuard[] = [
  {
    name: 'overflow menu',
    sourcePath: 'components/habits/habit-row.tsx',
    mount: /<Menu\b/,
    firstLine: "title={habit.title || t('habits.actions.menuTitle')}",
  },
  {
    name: 'sub habit sheet',
    sourcePath: 'components/habits/create-habit-modal.tsx',
    mount: /<HabitCreateFrame\b/,
    firstLine: 'title={sheetTitle}',
  },
  {
    name: 'move parent screen',
    sourcePath: 'components/habit-list/move-parent-dialog.tsx',
    mount: /<FlowScreen\b/,
    firstLine: "<FlowScreen label={subject} onDismiss={leave}>",
  },
  {
    name: 'reschedule sheet',
    sourcePath: 'components/habits/reschedule-sheet.tsx',
    mount: /<Sheet\b/,
    firstLine: "accessibleTitle={t('habits.reschedule.title')}",
  },
  {
    name: 'delete confirmation',
    sourcePath: 'components/habit-list/confirm-dialogs.tsx',
    mount: /<ConfirmSheet\b/,
    firstLine: "title={t('habits.deleteConfirmTitle')}",
  },
  {
    name: 'selection tray confirmation',
    sourcePath: 'components/today/today-modals.tsx',
    mount: /<ConfirmSheet\b/,
    firstLine: 'title={t("habits.bulkDeleteTitle")}',
  },
]

function source(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8')
}

describe('habit list overlay caller guards', () => {
  it.each(overlays)('$name mounts with an accessible name without a nested scroller', (overlay) => {
    const caller = source(overlay.sourcePath)
    const sheet = source('components/ui/sheet.tsx')
    const parentPrompt = source('components/habits/use-parent-prompt-queue.ts')
    const habitList = ['components/habit-list.tsx', 'components/habits/use-habit-list-state.ts',
      'components/habits/use-parent-prompt-queue.ts', '../../packages/shared/src/hooks/parent-prompt-queue-core.ts']
      .map(source).join('\n')
    expect(caller).toMatch(overlay.mount)
    expect(caller).toContain(overlay.firstLine)
    if (overlay.name === 'move parent screen') {
      expect(caller).toContain('nestedScrollEnabled')
      expect(caller).toContain("selectionOnly ? selectionTitle ?? t('habits.form.parentHabit')")
    }
    else expect(caller).not.toMatch(/<ScrollView\b|<FlatList\b/)
    expect(sheet.indexOf('const header =')).toBeLessThan(sheet.indexOf('<KeyboardAwareSheetScrollView'))
    expect(habitList).not.toContain('onConfirmSkip=')
    expect(habitList).toContain('onUndo: () => releaseOptimisticResolution(habitId, record, habit.parentId)')
    expect(habitList).toContain('await mutation')
    expect(habitList).toMatch(/const mutation = skipHabit\(\{\s*habitId,\s*date: record\.date,\s*onUndo:/)
    expect(parentPrompt).toMatch(/skipHabit:\s*inputs\.skipMutation\.mutateAsync\b/)
  })
})
