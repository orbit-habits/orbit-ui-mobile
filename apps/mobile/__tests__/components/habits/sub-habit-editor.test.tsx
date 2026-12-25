import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SubHabitEditor } from '@/components/habits/create-habit-modal/sub-habit-editor'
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
})
