import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5 } }), useHasProAccess: () => true }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false }) }))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: vi.fn() }))
vi.mock('@/hooks/use-checklist-templates', () => ({ useChecklistTemplates: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }), useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }), useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }) }))
vi.mock('@/components/habits/use-linkable-goals', () => ({ useLinkableGoals: () => ({ data: [], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))
vi.mock('@/hooks/use-tags', () => ({ useTags: () => ({ tags: [] }), useCreateTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useUpdateTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useDeleteTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useSuggestTags: () => ({ isPending: false, mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({ data: undefined }) }))
vi.mock('@/hooks/use-astra-allowance-copy', () => ({ useAstraAllowanceCopy: () => (key: string) => key }))

const HEIGHT = 915
const LONG_HABIT = 'Beber dois litros de água antes do almoço'
function SummaryInner({ messages, title, itemType, height = HEIGHT, mode = 'edit' }: Readonly<{ messages: typeof ptBR; title: string; itemType: 'task' | 'habit'; height?: number; mode?: 'create' | 'edit' }>) {
  const task = itemType === 'task'
  const formHelpers = useHabitForm({
    initialData: {
      title, itemType, frequencyUnit: task ? null : 'Day', frequencyQuantity: task ? null : 1,
      dueDate: '2026-12-01', dueTime: '08:00', dueEndTime: task ? '' : '09:00', reminderEnabled: !task,
    },
  })
  const tags = useTagSelection()
  const fields: GuidedHabitFields = { tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [0, 15], onReminderTimesChange: vi.fn() }
  return (
    <div style={{ height, display: 'flex', flexDirection: 'column' }}>
      <GuidedHabitFlow mode={mode} formHelpers={formHelpers} fields={fields} lockedGeneral={null} fromConversation={false} pending={false}
        saveError={null} createLabel={messages.habits.flow.continue} onSubmit={vi.fn()} onClose={vi.fn()} />
    </div>
  )
}

function SummaryStep({ locale, messages, title, itemType, height, mode }: Readonly<{ locale: 'pt-BR' | 'en'; messages: typeof ptBR; title: string; itemType: 'task' | 'habit'; height?: number; mode?: 'create' | 'edit' }>) {
  return <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><SummaryInner messages={messages} title={title} itemType={itemType} height={height} mode={mode} /></NextIntlClientProvider>
}

describe('the guided habit flow block in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([320, 412, 1440].flatMap((width) => [{ width, locale: 'pt-BR' as const, messages: ptBR }, { width, locale: 'en' as const, messages: en as typeof ptBR }]))(
    'keeps every word of the summary sentence and every action inside the window, whole and on one line, with zero mono values at $width px in $locale', async ({ width, locale, messages }) => {
      const flow = messages.habits.flow
      for (const label of [flow.summary.title, flow.summary.type, flow.summary.when, flow.summary.time, flow.summary.duration, flow.summary.reminder, flow.summary.emoji, flow.more]) {
        expect(label.trim().split(/\s+/).length, label).toBeLessThanOrEqual(2)
      }
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || width >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: HEIGHT } })
      try {
        for (const [itemTitle, itemType] of [['t', 'task'], [LONG_HABIT, 'habit']] as const) {
          const view = render(<SummaryStep locale={locale} messages={messages} title={itemTitle} itemType={itemType} />)
          const markup = view.container.innerHTML
          view.unmount()
          await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><style>*{animation:none!important;transition:none!important}</style><body style="margin:0">${markup}</body></html>`)
          await loadAppFonts(page)
          const summary = await page.evaluate(() => {
            const screen = document.querySelector('[data-screen="sentence"]')!
            const textLines = (element: Element) => {
              const tops: number[] = []
              const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent?.trim()) continue
                const range = document.createRange()
                range.selectNodeContents(node)
                for (const rect of range.getClientRects()) if (rect.width > 0) tops.push(rect.top)
              }
              tops.sort((a, b) => a - b)
              return tops.filter((top, index) => index === 0 || top - tops[index - 1]! > 4).length
            }
            const words = [...screen.querySelectorAll<HTMLElement>('[data-sentence-word]')]
            const actions = [...screen.querySelectorAll<HTMLElement>('button[data-variant]')].filter((button) => button.textContent.trim())
            const outside = [...words, ...actions].filter((node) => { const rect = node.getBoundingClientRect(); return rect.left < -1 || rect.right > innerWidth + 1 }).map((node) => node.textContent.trim())
            const monoFonts = [...screen.querySelectorAll<HTMLElement>('*')].filter((node) => node.children.length === 0 && node.textContent.trim() && /mono/i.test(getComputedStyle(node).fontFamily)).map((node) => node.textContent.trim())
            return {
              sentence: screen.querySelector('[data-scene="sentence"]')!.textContent, wordCount: words.length, outside, monoFonts,
              ellipsis: words.filter((word) => getComputedStyle(word).textOverflow === 'ellipsis').map((word) => word.textContent.trim()),
              wrappedActions: actions.filter((button) => textLines(button) > 1 || button.scrollWidth > button.clientWidth).map((button) => button.textContent.trim()),
              sideways: document.documentElement.scrollWidth - innerWidth,
              hasPages: [...screen.querySelectorAll('[data-sentence-word]')].every((word) => word.getAttribute('role') === 'button' && Boolean(word.getAttribute('aria-label'))),
            }
          })
          expect(summary.sentence.toLowerCase(), 'the whole name of the habit stays in the sentence').toContain(itemTitle.toLowerCase())
          expect(summary.wordCount, 'the summary shows the words of its answers').toBeGreaterThanOrEqual(5)
          expect(summary.hasPages, 'each word is a button with a name').toBe(true)
          expect(summary.outside).toEqual([])
          expect(summary.monoFonts).toEqual([])
          expect(summary.ellipsis).toEqual([])
          expect(summary.wrappedActions).toEqual([])
          expect(summary.sideways).toBeLessThanOrEqual(0)
        }
      } finally { await page.close(); vi.unstubAllGlobals() }
    }, 60_000)

  it.each([{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 412, height: 915 }].flatMap((phone) => [{ ...phone, locale: 'pt-BR' as const, messages: ptBR }, { ...phone, locale: 'en' as const, messages: en as typeof ptBR }]))(
    'fits the guided create step and the summary of a task and a long habit with no vertical scroll and every action inside the window at $width by $height in $locale', async ({ width, height, locale, messages }) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
      const measured: string[] = []
      try {
        for (const [name, title, itemType, mode] of [['create', '', 'habit', 'create'], ['task summary', 't', 'task', 'edit'], ['habit summary', LONG_HABIT, 'habit', 'edit']] as const) {
          const view = render(<SummaryStep locale={locale} messages={messages} title={title} itemType={itemType} height={height} mode={mode} />)
          const markup = view.container.innerHTML
          view.unmount()
          await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><style>*{animation:none!important;transition:none!important}</style><body style="margin:0">${markup}</body></html>`)
          await loadAppFonts(page)
          const result = await page.evaluate(() => {
            const screen = document.querySelector('[data-screen="sentence"]')!
            const actions = [...screen.querySelectorAll<HTMLElement>('button[data-variant]')].filter((button) => button.textContent.trim())
            return {
              overflow: document.documentElement.scrollHeight - innerHeight,
              screen: screen.scrollHeight - screen.clientHeight,
              headings: screen.querySelectorAll('h1').length,
              hidden: actions.filter((button) => { const rect = button.getBoundingClientRect(); return rect.top < 0 || rect.bottom > innerHeight + 1 }).map((button) => button.textContent.trim()),
              actions: actions.length,
            }
          })
          measured.push(`${name}: page overflow ${result.overflow} px, screen overflow ${result.screen} px`)
          expect(result.overflow, `${name} scrolls`).toBeLessThanOrEqual(0)
          expect(result.screen, `${name} screen overflow`).toBeLessThanOrEqual(1)
          expect(result.headings, `${name} question headings`).toBe(1)
          expect(result.actions, `${name} actions`).toBeGreaterThan(0)
          expect(result.hidden, `${name} actions out of the window`).toEqual([])
        }
      } finally { await page.close(); vi.unstubAllGlobals() }
      if (process.env.MEASURE) process.stdout.write(`Measured guided habit ${locale} ${width}x${height}:\n${measured.join('\n')}\n`)
    }, 60_000)
})
