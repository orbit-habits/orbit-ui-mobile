import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..', '..')

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === '__tests__' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

const sources = ['app', 'components', 'hooks', 'lib'].flatMap((directory) => sourceFiles(join(root, directory)))
  .map((path) => ({ path: relative(root, path), text: readFileSync(path, 'utf8') }))

const PRESS_SCALE_OWNERS = ['components/ui/motion-pressable.tsx', 'components/motion/press-scale.tsx', 'components/ui/list-row.tsx', 'components/kit/press.tsx']

const PRESS_SCALE_WRITE = /scale:[^,}\]]*\b0\.9[69]\b|orbitalMotion\.press\.scale|pressedScale|PressedScale/

const LISTED_PRESS_CONTROLS = [
  'components/ui/year-picker.tsx',
  'components/ui/select-check.tsx',
  'components/ui/picker-row.tsx',
  'components/ui/date-field.tsx',
  'components/ui/time-field.tsx',
  'components/ui/sheet.tsx',
  'components/ui/list-row.tsx',
  'components/upgrade/purchase-actions.tsx',
  'components/chat/answer-block.tsx',
  'components/habits/habit-row-check-circle.tsx',
  'components/habits/habit-row-trailing.tsx',
  'components/habits/habit-row.tsx',
  'components/habits/habit-checklist.tsx',
  'components/habits/selection-tray.tsx',
  'components/habit-list/habit-drill.tsx',
  'components/habits/habit-form-fields/reminder-section.tsx',
  'components/habits/habit-form-fields/scheduled-reminder-section.tsx',
  'components/habits/create-habit-modal/sub-habit-editor.tsx',
  'components/shell/composer.tsx',
  'components/message-bubble.tsx',
  'components/referral/referral-drawer.tsx',
]

const PRESS_PRIMITIVE_IMPORT = /from ['"]@\/components\/(?:ui\/motion-pressable|motion\/press-scale|kit\/press|ui\/inset-focus-pressable|ui\/pill-button|ui\/icon-button)['"]/

describe('mobile press scale primitives', () => {
  it('writes a press scale only in the shared press primitives, so no control snaps without the press transition', () => {
    const writers = sources.filter(({ path, text }) => !PRESS_SCALE_OWNERS.includes(path) && PRESS_SCALE_WRITE.test(text)).map(({ path }) => path)
    expect(writers).toEqual([])
  })

  it.each(LISTED_PRESS_CONTROLS)('%s keeps its press on a shared press primitive', (path) => {
    const source = sources.find((candidate) => candidate.path === path)
    expect(source, `${path} exists`).toBeDefined()
    expect(PRESS_PRIMITIVE_IMPORT.test(source!.text)).toBe(true)
  })
})
