import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { __setFocusImpl } from '../../../test-mocks/react-native'
import { SubHabitEditor, type SubHabitEntry } from '@/components/habits/create-habit-modal/sub-habit-editor'
import { PaperScope } from '@/components/kit/paper'
import { createTokensV2 } from '@/lib/theme'
import { PaperThemeProvider } from '@/lib/theme-provider'
import { useAppTheme } from '@/lib/use-app-theme'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

function InTheme({ mode, children }: Readonly<{ mode: 'dark' | 'light'; children: ReactNode }>) {
  return <PaperThemeProvider theme={{ ...useAppTheme(), savedTheme: mode }} paper={mode}>{children}</PaperThemeProvider>
}

describe('the habits inside a habit on the paper of the answers', () => {
  it.each([['dark', 'light'], ['light', 'dark']] as const)('draws the remove icon with the ink of the opposite paper in the %s theme', (themeMode, paper) => {
    let tree!: ReactTestRenderer
    void act(() => { tree = create(<InTheme mode={themeMode}><PaperScope tone="flip"><SubHabitEditor subHabits={[{ id: 'sub-1', value: 'Warm up' }]} onUpdateSubHabit={vi.fn()} onRemoveSubHabit={vi.fn()} onAddSubHabit={vi.fn()} /></PaperScope></InTheme>) })
    const remove = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'habits.form.removeSubHabit')[0]!
    const colors = remove.findAll((node) => typeof node.type === 'string' && typeof node.props.color === 'string').map((node) => node.props.color as string)
    expect([...new Set(colors)]).toEqual([createTokensV2('orange', paper).fg1])
    void act(() => tree.update(<></>))
  })

  it('focuses the new row on Add sub-habit, ignores Enter on an empty row, and adds and focuses the next row on Enter with text', () => {
    const focusedLabels: string[] = []
    function Harness() {
      const [subHabits, setSubHabits] = useState<SubHabitEntry[]>([])
      return (
        <InTheme mode="dark">
          <PaperScope tone="flip">
            <SubHabitEditor
              subHabits={subHabits}
              onAddSubHabit={() => setSubHabits((current) => [...current, { id: `sub-${current.length + 1}`, value: '' }])}
              onUpdateSubHabit={(id, value) => setSubHabits((current) => current.map((entry) => (entry.id === id ? { ...entry, value } : entry)))}
              onRemoveSubHabit={(id) => setSubHabits((current) => current.filter((entry) => entry.id !== id))}
            />
          </PaperScope>
        </InTheme>
      )
    }

    __setFocusImpl((props) => { focusedLabels.push(String(props.accessibilityLabel)) })
    let tree!: ReactTestRenderer
    void act(() => { tree = create(<Harness />) })

    const addButton = () => tree.root.findAll((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'habits.form.addSubHabit')[0]!
    const inputs = () => tree.root.findAll((node) => String(node.type) === 'TextInput')

    void act(() => { (addButton().props.onPress as () => void)() })
    expect(inputs()).toHaveLength(1)
    expect(focusedLabels).toEqual(['habits.form.subHabitInputLabel'])

    void act(() => { (inputs()[0]!.props.onSubmitEditing as () => void)() })
    expect(inputs()).toHaveLength(1)
    expect(focusedLabels).toHaveLength(1)

    void act(() => { (inputs()[0]!.props.onChangeText as (text: string) => void)('Drink water') })
    void act(() => { (inputs()[0]!.props.onSubmitEditing as () => void)() })
    expect(inputs()).toHaveLength(2)
    expect(focusedLabels).toHaveLength(2)

    void act(() => tree.unmount())
    __setFocusImpl(() => {})
  })
})
