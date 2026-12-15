import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { OptionCard } from '@/components/ui/option-card'
import { QuestionFlow } from '@/components/ui/question-flow'
import { QuestionRow } from '@/components/ui/question-row'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5 } }), useHasProAccess: () => true }))
const phraseRead = vi.hoisted(() => ({ mutateAsync: vi.fn() }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: phraseRead.mutateAsync, isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false }) }))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: vi.fn() }))
vi.mock('@/hooks/use-checklist-templates', () => ({ useChecklistTemplates: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }), useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }), useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }) }))
vi.mock('@/components/habits/goal-linking-field', () => ({ useLinkableGoals: () => ({ data: [], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))
vi.mock('@/hooks/use-tags', () => ({ useTags: () => ({ tags: [] }), useCreateTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useUpdateTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useDeleteTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useSuggestTags: () => ({ isPending: false, mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({ data: undefined }) }))
vi.mock('@/hooks/use-astra-allowance-copy', () => ({ useAstraAllowanceCopy: () => (key: string) => key }))

const HEIGHT = 915
const LONG_HABIT = 'Beber dois litros de água antes do almoço'
const optionalQuestions = (flow: typeof ptBR.habits.flow) => [
  flow.tags.manage,
  ...(['description', 'checklist', 'subHabits', 'avoid', 'slipAlert', 'tags', 'goals', 'endDate', 'parent'] as const).map((id) => flow.optional[id]),
]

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

function CreateInner({ height }: Readonly<{ height: number }>) {
  const formHelpers = useHabitForm({ initialData: { title: 'send money' } })
  const tags = useTagSelection()
  const fields: GuidedHabitFields = { tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [0, 15], onReminderTimesChange: vi.fn() }
  return (
    <div style={{ height, display: 'flex', flexDirection: 'column' }}>
      <GuidedHabitFlow mode="create" formHelpers={formHelpers} fields={fields} lockedGeneral={null} fromConversation={false} pending={false} saveError={null} createLabel="" onSubmit={vi.fn()} onClose={vi.fn()} />
    </div>
  )
}

function SummaryStep({ locale, messages, title, itemType, height, mode }: Readonly<{ locale: 'pt-BR' | 'en'; messages: typeof ptBR; title: string; itemType: 'task' | 'habit'; height?: number; mode?: 'create' | 'edit' }>) {
  return <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><SummaryInner messages={messages} title={title} itemType={itemType} height={height} mode={mode} /></NextIntlClientProvider>
}

function Step({ messages }: Readonly<{ messages: typeof ptBR }>) {
  const flow = messages.habits.flow
  return (
    <div style={{ height: HEIGHT, display: 'flex', flexDirection: 'column' }}>
      <QuestionFlow flow="habit_create" stepKey="when" direction={1} question={flow.when.question} line={flow.when.line} position={2} total={4}
        progressLabel={flow.progress.replace('{position}', '2').replace('{total}', '4')} backLabel={flow.back} closeLabel={flow.close} onBack={() => {}} onClose={() => {}}
        options={<>
          <OptionCard label={flow.when.today} onSelect={() => {}} />
          <OptionCard label={flow.when.tomorrow} onSelect={() => {}} />
          <OptionCard label={flow.when.everyDay} onSelect={() => {}} />
          <OptionCard label={flow.when.noDate} onSelect={() => {}} />
        </>}
        primary={{ label: flow.continue, onPress: () => {} }} />
    </div>
  )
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

  async function measure(width: number, messages: typeof ptBR) {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || width >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const view = render(<Step messages={messages} />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: HEIGHT } })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0">${view.container.innerHTML}</body></html>`)
      return await page.evaluate(() => {
        const header = document.querySelector('[data-question-flow] header')!.getBoundingClientRect()
        const main = document.querySelector('[data-question-flow] [data-flow-scroll]')!.getBoundingClientRect()
        const block = document.querySelector('[data-question-flow] [data-flow-scroll] > div')!.getBoundingClientRect()
        const primary = document.querySelector('[data-flow-primary] button')!.getBoundingClientRect()
        const options = document.querySelector('[data-question-flow] [data-option-group]')!.getBoundingClientRect()
        const button = document.querySelector<HTMLElement>('[data-flow-primary] button')!
        const label = document.createRange()
        label.selectNodeContents(button)
        const buttonStyle = getComputedStyle(button)
        const hugWidth = label.getBoundingClientRect().width + Number.parseFloat(buttonStyle.paddingLeft) + Number.parseFloat(buttonStyle.paddingRight)
        return { header: { bottom: header.bottom }, main: { top: main.top, bottom: main.bottom, left: main.left, right: main.right }, block: { top: block.top, bottom: block.bottom, left: block.left, right: block.right }, options: { bottom: options.bottom }, primary: { top: primary.top, left: primary.left, right: primary.right, width: primary.width, hugWidth } }
      })
    } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
  }

  it.each([320, 360, 384, 412].flatMap((width) => [{ width, locale: 'pt-BR', messages: ptBR }, { width, locale: 'en', messages: en as typeof ptBR }]))(
    'centres the block between the header and the pinned primary action at $width px in $locale', async ({ width, messages }) => {
      const geometry = await measure(width, messages)
      const freeCentre = (geometry.main.top + geometry.main.bottom) / 2
      const blockCentre = (geometry.block.top + geometry.block.bottom) / 2
      expect(Math.abs(blockCentre - freeCentre), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(geometry.primary.top).toBeGreaterThanOrEqual(geometry.main.bottom)
    })

  it('centres the block in the content column on wide, with the primary action 16 under it and at most 360 wide', async () => {
    const geometry = await measure(1352, ptBR)
    const columnCentre = (geometry.main.left + geometry.main.right) / 2
    expect(Math.abs((geometry.block.left + geometry.block.right) / 2 - columnCentre), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
    expect(Math.abs((geometry.block.top + geometry.block.bottom) / 2 - (geometry.main.top + geometry.main.bottom) / 2)).toBeLessThanOrEqual(1)
    expect(geometry.block.right - geometry.block.left).toBeLessThanOrEqual(592)
    expect(geometry.primary.width).toBeLessThanOrEqual(360)
    expect(Math.abs(geometry.primary.width - geometry.primary.hugWidth), `the wide primary action hugs its label: ${JSON.stringify(geometry.primary)}`).toBeLessThanOrEqual(1)
    expect(Math.abs((geometry.primary.left + geometry.primary.right) / 2 - columnCentre), `the wide primary action sits in the centre under the block: ${JSON.stringify(geometry.primary)}`).toBeLessThanOrEqual(1)
    expect(Math.round(geometry.primary.top - geometry.options.bottom)).toBe(16)
  })

  it.each([320, 412])('keeps the primary action full width in the compact shell at %i px', async (width) => {
    const geometry = await measure(width, ptBR)
    expect(Math.round(geometry.primary.width)).toBe(width - 32)
  })

  it.each([320, 360, 384, 412].flatMap((width) => [{ width, locale: 'pt-BR', messages: ptBR }, { width, locale: 'en', messages: en as typeof ptBR }]))(
    'keeps each question whole and a long list of chosen names on one line of its optional row at $width px in $locale', async ({ width, messages }) => {
      const questions = optionalQuestions(messages.habits.flow)
      const row = (question: string) => <QuestionRow key={question} question={question} value="Saúde, Trabalho, Casa, Estudos e Família" onPress={() => {}} />
      const view = render(<div style={{ padding: 16 }}>{questions.map(row)}</div>)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: HEIGHT } })
      try {
        await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body style="margin:0">${view.container.innerHTML}</body></html>`)
        const rows = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-question-row]')].map((row) => {
          const lines = (node: HTMLElement) => { const range = document.createRange(); range.selectNodeContents(node); return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size }
          const label = row.querySelector<HTMLElement>('[data-fit=label]')!
          const value = row.querySelector<HTMLElement>('[data-question-value] [data-fit=user]')!
          return { question: label.textContent, lines: lines(label), fits: label.scrollWidth <= label.clientWidth, value: { lines: lines(value), overflow: getComputedStyle(value).textOverflow, text: value.textContent } }
        }))
        expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-fit=label]')].filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent))).toEqual([])
        expect(rows).toHaveLength(questions.length)
        for (const row of rows) expect(row, JSON.stringify(row)).toMatchObject({ lines: 1, fits: true, value: { lines: 1, overflow: 'ellipsis', text: 'Saúde, Trabalho, Casa, Estudos e Família' } })
      } finally { await page.close(); view.unmount() }
    })

  it.each([{ locale: 'pt-BR', messages: ptBR }, { locale: 'en', messages: en as typeof ptBR }])(
    'scales QuestionRow text with the root font size and wraps long questions without running over the chevron at 200% text in $locale', async ({ messages }) => {
      const questions = optionalQuestions(messages.habits.flow)
      const row = (question: string) => <QuestionRow key={question} question={question} value="Saúde, Trabalho, Casa, Estudos e Família" onPress={() => {}} />
      const view = render(<div style={{ padding: 16 }}>{questions.map(row)}</div>)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 320, height: HEIGHT } })
      try {
        await page.setContent(`<!DOCTYPE html><html class="dark" style="font-size:32px"><style>${stylesheet}</style><body style="margin:0">${view.container.innerHTML}</body></html>`)
        const rows = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-question-row]')].map((row) => {
          const lines = (node: HTMLElement) => { const range = document.createRange(); range.selectNodeContents(node); return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size }
          const label = row.querySelector<HTMLElement>('[data-fit=label]')!
          const value = row.querySelector<HTMLElement>('[data-question-value] [data-fit=user]')!
          const chevron = row.querySelector<SVGElement>('svg')!
          return {
            question: label.textContent, lines: lines(label), fontSize: parseFloat(getComputedStyle(label).fontSize),
            fits: label.scrollWidth <= label.clientWidth && label.scrollHeight <= label.clientHeight,
            clearsChevron: Math.round(label.getBoundingClientRect().right) <= Math.round(chevron.getBoundingClientRect().left - 12),
            value: { lines: lines(value), fontSize: parseFloat(getComputedStyle(value).fontSize), overflow: getComputedStyle(value).textOverflow },
          }
        }))
        expect(rows).toHaveLength(questions.length)
        expect(rows.some((item) => item.lines > 1)).toBe(true)
        for (const item of rows) expect(item, JSON.stringify(item)).toMatchObject({ fontSize: 32, fits: true, clearsChevron: true, value: { lines: 1, fontSize: 28, overflow: 'ellipsis' } })
      } finally { await page.close(); view.unmount() }
    })

  it.each([320, 412, 1440].flatMap((width) => [{ width, locale: 'pt-BR' as const, messages: ptBR }, { width, locale: 'en' as const, messages: en as typeof ptBR }]))(
    'keeps every summary icon chip on one line, zero mono values, short labels and a full-width title at $width px in $locale', async ({ width, locale, messages }) => {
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
          await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0">${markup}</body></html>`)
          await loadAppFonts(page)
          const summary = await page.evaluate(({ expectedTitleLabel, expectedTitle }) => {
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
            const group = document.querySelector<HTMLElement>('[data-question-flow] fieldset')!
            const card = group.querySelector<HTMLElement>('[data-summary-card]')
            const legacyRows = group.querySelectorAll('[data-question-row], [data-slot^="list-row-"]').length
            const monoFonts = [...group.querySelectorAll<HTMLElement>('*')].filter((node) => node.children.length === 0 && node.textContent.trim() && /mono/i.test(getComputedStyle(node).fontFamily)).map((node) => node.textContent.trim())
            const appLabels = [...group.querySelectorAll<HTMLElement>('[data-fit="label"]'), ...[...group.querySelectorAll<HTMLElement>('button')].filter((button) => !card?.contains(button))]
            const wrappedLabels = appLabels.filter((node) => textLines(node) > 1 || node.scrollWidth > node.clientWidth).map((node) => node.textContent.trim())
            if (!card) return { hasCard: false, legacyRows, monoFonts, wrappedLabels, cardInnerWidth: 0, title: null, besideTitle: [], chips: [] }
            const cardRect = card.getBoundingClientRect()
            const cardStyle = getComputedStyle(card)
            const innerLeft = cardRect.left + Number.parseFloat(cardStyle.paddingLeft)
            const innerRight = cardRect.right - Number.parseFloat(cardStyle.paddingRight)
            const buttons = [...card.querySelectorAll<HTMLButtonElement>('button')]
            const titleButton = buttons.find((button) => button.getAttribute('aria-label') === `${expectedTitleLabel}, ${expectedTitle}`) ?? null
            const titleRect = titleButton?.getBoundingClientRect() ?? null
            const besideTitle = titleRect ? buttons.filter((button) => button !== titleButton).map((button) => button.getBoundingClientRect()).filter((rect) => rect.bottom > titleRect.top + 1 && rect.top < titleRect.bottom - 1).map((rect) => rect.width) : []
            const chips = [...card.querySelectorAll<HTMLButtonElement>('button.chip')].map((chip) => {
              const rect = chip.getBoundingClientRect()
              const icon = chip.querySelector('svg')?.getBoundingClientRect()
              const textRange = document.createRange()
              const label = chip.querySelector<HTMLElement>('[data-fit=label]')
              const textNode = label && [...label.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
              if (textNode) textRange.selectNodeContents(textNode)
              const textRect = textRange.getBoundingClientRect()
              return {
                ariaLabel: chip.getAttribute('aria-label') ?? '',
                fits: chip.scrollWidth <= chip.clientWidth && rect.left >= innerLeft - 1 && rect.right <= innerRight + 1,
                lines: textLines(chip),
                labelFit: label?.dataset.fit ?? null,
                iconInline: Boolean(icon && Math.round(icon.width) === 16 && icon.right <= textRect.left + 1 && Math.abs((icon.top + icon.bottom) / 2 - (textRect.top + textRect.bottom) / 2) <= 2),
                overflow: getComputedStyle(chip).textOverflow,
                fontFamily: getComputedStyle(chip).fontFamily,
              }
            })
            return {
              hasCard: true, legacyRows, monoFonts, wrappedLabels, cardInnerWidth: innerRight - innerLeft, besideTitle, chips,
              title: titleButton && titleRect ? { width: titleRect.width, lines: textLines(titleButton), overflow: getComputedStyle(titleButton).textOverflow, text: titleButton.textContent } : null,
            }
          }, { expectedTitleLabel: flow.summary.title, expectedTitle: itemTitle })

          expect(summary.hasCard).toBe(true)
          expect(summary.legacyRows).toBe(0)
          expect(summary.monoFonts).toEqual([])
          expect(summary.wrappedLabels).toEqual([])
          expect(summary.besideTitle).toEqual([])
          expect(summary.title).not.toBeNull()
          expect(Math.abs(summary.title!.width - summary.cardInnerWidth)).toBeLessThanOrEqual(1)
          expect(summary.title!.overflow).not.toBe('ellipsis')
          expect(summary.title!.text).toBe(itemTitle)
          if (itemTitle === LONG_HABIT && width === 320) expect(summary.title!.lines).toBeGreaterThan(1)
          expect(summary.chips).toHaveLength(5)
          for (const chip of summary.chips) {
            expect(chip.ariaLabel.split(', ')[0]!.trim().split(/\s+/).length, chip.ariaLabel).toBeLessThanOrEqual(2)
            expect(chip, chip.ariaLabel).toMatchObject({ fits: true, lines: 1, iconInline: true, labelFit: 'label' })
            expect(chip.overflow, chip.ariaLabel).not.toBe('ellipsis')
            expect(chip.fontFamily, chip.ariaLabel).not.toMatch(/mono/i)
          }
        }
      } finally { await page.close(); vi.unstubAllGlobals() }
    })

  it.each([{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 412, height: 915 }].flatMap((phone) => [{ ...phone, locale: 'pt-BR' as const, messages: ptBR }, { ...phone, locale: 'en' as const, messages: en as typeof ptBR }]))(
    'fits the guided create step and the summary of a task and a long habit with no vertical scroll, one mascot line and one question line at $width by $height in $locale', async ({ width, height, locale, messages }) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
      const measured: string[] = []
      try {
        for (const [name, title, itemType, mode] of [['create', '', 'habit', 'create'], ['task summary', 't', 'task', 'edit'], ['habit summary', LONG_HABIT, 'habit', 'edit']] as const) {
          const view = render(<SummaryStep locale={locale} messages={messages} title={title} itemType={itemType} height={height} mode={mode} />)
          const markup = view.container.innerHTML
          view.unmount()
          await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0">${markup}</body></html>`)
          await loadAppFonts(page)
          const result = await page.evaluate(() => {
            const lines = (element: Element) => { const tops = new Set<number>(); const range = document.createRange(); range.selectNodeContents(element); for (const rect of range.getClientRects()) tops.add(Math.round(rect.top / 4)); return tops.size }
            const flow = document.querySelector('[data-question-flow]')!
            const scroll = flow.querySelector('[data-flow-scroll]')!
            const line = flow.querySelector('[data-flow-orbit-group] p')
            return { overflow: scroll.scrollHeight - scroll.clientHeight, title: lines(flow.querySelector('h1')!), line: line ? lines(line) : 0, mascots: [...flow.querySelectorAll('[data-flow-orbit-group] svg')].map((svg) => Math.round(svg.getBoundingClientRect().width)), iconless: [...flow.querySelectorAll('[data-option-card]')].filter((card) => !card.querySelector('svg')).length }
          })
          measured.push(`${name}: overflow ${result.overflow} px, title ${result.title} line, Orbit line ${result.line} line`)
          expect(result.overflow, `${name} scrolls`).toBeLessThanOrEqual(0)
          expect(result.title, `${name} title lines`).toBeLessThanOrEqual(1)
          expect(result.line, `${name} Orbit line lines`).toBeLessThanOrEqual(1)
          expect(result.mascots, `${name} mascots`).toEqual([48])
          expect(result.iconless, `${name} options without an icon`).toBe(0)
        }
      } finally { await page.close(); vi.unstubAllGlobals() }
      if (process.env.MEASURE) process.stdout.write(`Measured guided habit ${locale} ${width}x${height}:\n${measured.join('\n')}\n`)
    }, 60_000)

  it.each([{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 1352, height: HEIGHT }].flatMap((screenSize) => (['when', 'time'] as const).map((step) => ({ ...screenSize, step }))))(
    'moves no control of the $step step when the proposal of a late read arrives at $width by $height', async ({ width, height, step }) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || width >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      let arrive!: (response: unknown) => void
      phraseRead.mutateAsync.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve }))
      const flow = en.habits.flow
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      const view = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><CreateInner height={height} /></NextIntlClientProvider>)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
      const places = async () => {
        await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0">${view.container.innerHTML}</body></html>`)
        await loadAppFonts(page)
        return page.evaluate(() => [...document.querySelectorAll('h1, [data-option-card], [data-flow-scroll] input, [data-flow-primary] button')].map((node) => {
          const box = node.getBoundingClientRect()
          return [node.tagName, Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)].join(' ')
        }))
      }
      try {
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.continue })) })
        if (step === 'time') await act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.when.everyDay })) })
        expect(document.querySelector('[data-question-flow]')?.getAttribute('data-step')).toBe(step)
        const before = await places()
        await act(async () => { arrive({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:30', subHabits: [], checklistItems: [] }) })
        expect(document.querySelectorAll('[data-proposed]')).toHaveLength(1)
        expect(await places()).toEqual(before)
      } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
    }, 60_000)
})
