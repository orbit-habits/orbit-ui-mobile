import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { makeRestartPlanPreview, makeTypedHabitsPreview, makeExistingHabitPreview, makePlacementPreview, makeParentChoicePreview, makeBulkCreateExecutionResponse, makeBulkUpdateExecutionResponse, makeCreateHabitsPreview, makeDeleteHabitsPreview, makeTicketTaskPreview, TICKET_TASK_DESCRIPTION } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import type { ReactNode } from 'react'
import { IntlMessageFormat } from 'intl-messageformat'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { breakdownSubHabits, goalListCardFixture, makeActionResult, makeHeldHabitMessage, habitListCardFixture } from '@orbit/shared/test-support/chat-fixtures'
import { MessageBubble } from '@/components/chat/message-bubble'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { BreakdownSuggestion } from '@/components/chat/breakdown-suggestion'
import { GoalListCard } from '@/components/chat/goal-list-card'
import { ActionChips } from '@/components/chat/action-chips'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { readControlHitArea } from '@/test-support/control-hit-area'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-habits', () => ({ useHabits: () => ({ data: { habitsById: new Map() } }), useLogHabit: () => ({ mutate: vi.fn() }), useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabits: () => ({ data: { habitsById: new Map() } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }) }
})

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
vi.mock('@/hooks/use-resolve-clarification', () => ({ useResolveClarification: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

const viewports = [1352, 1100, 412, 320]
const deletionSubjects = [
  { subject: 'habits', capabilityId: 'habits.bulk.delete', actionKey: 'deleteHabits',
    english: ['The habit and everything inside it leave your list.', '# habits and everything inside them leave your list.'],
    portuguese: ['O hábito e tudo o que há nele serão removidos da sua lista.', '# hábitos e tudo o que há neles serão removidos da sua lista.'] },
  { subject: 'goals', capabilityId: 'goals.delete', actionKey: 'deleteGoal',
    english: ['The goal leaves your list.', '# goals leave your list.'],
    portuguese: ['A meta será removida da sua lista.', '# metas serão removidas da sua lista.'] },
  { subject: 'tags', capabilityId: 'tags.delete', actionKey: 'deleteTag',
    english: ['The tag leaves your list.', '# tags leave your list.'],
    portuguese: ['A tag será removida da sua lista.', '# tags serão removidas da sua lista.'] },
  { subject: 'alerts', capabilityId: 'notifications.delete', actionKey: 'deleteNotifications',
    english: ['The alert leaves your list.', '# alerts leave your list.'],
    portuguese: ['O aviso será removido da sua lista.', '# avisos serão removidos da sua lista.'] },
  { subject: 'memories', capabilityId: 'user-facts.delete', actionKey: 'deleteUserFacts',
    english: ['The memory leaves your list.', '# memories leave your list.'],
    portuguese: ['A memória será removida da sua lista.', '# memórias serão removidas da sua lista.'] },
  { subject: 'templates', capabilityId: 'checklist-templates.write', actionKey: 'deleteChecklistTemplate',
    english: ['The template leaves your list.', '# templates leave your list.'],
    portuguese: ['O modelo será removido da sua lista.', '# modelos serão removidos da sua lista.'] },
]
const countedActions = ['createHabits', 'rescheduleHabits', 'updateHabitEmojis', 'setCalendarSync', 'dismissCalendarImport', 'markAllNotificationsRead']
const locales = ['en', 'pt-BR'] as const
const message = makeHeldHabitMessage({ habitList: habitListCardFixture })
const operation = message.pendingOperations![0]!
const originalItem = operation.items![0]!
const fields = [...originalItem.fields, { ...originalItem.fields[0]!, field: 'frequency_unit', newValue: 'Day' }, { ...originalItem.fields[0]!, field: 'frequency_quantity', newValue: '1', valueType: 'number' }]
message.pendingOperations = [{ ...operation, changes: fields, items: [{ ...originalItem, fields }] }]

const previewKinds = {
  typed: () => makeTypedHabitsPreview(), existing: () => makeExistingHabitPreview(), restart: () => makeRestartPlanPreview(),
  create: () => makeCreateHabitsPreview(2), parent: () => makeParentChoicePreview(1), ticket: () => makeTicketTaskPreview(),
  delete: () => makeDeleteHabitsPreview(3), placement: () => makePlacementPreview(),
}

function Thread({ locale, width, children }: Readonly<{ locale: typeof locales[number]; width: number; children: ReactNode }>) {
  return <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt} timeZone="UTC">
    <div className="cv-thread" style={{ width: Math.min(width, 740) }}><div className="cv-turn">{children}</div></div>
  </NextIntlClientProvider>
}

const card = (pendingOperation: Parameters<typeof PendingOperationCard>[0]['pendingOperation'], extra: Partial<Parameters<typeof PendingOperationCard>[0]> = {}) =>
  <PendingOperationCard pendingOperation={pendingOperation} onRevise={vi.fn()} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} {...extra} />

function setViewport(width: number) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: width >= Number(query.match(/\d+/)?.[0]), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
}

describe('Pending preview geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    const compiled = await postcss([tailwind()]).process(appStyleSource(source), { from: source })
    const fonts = [400, 500].map((weight) => {
      const folder = weight === 400 ? '400Regular/Geist_400Regular.ttf' : '500Medium/Geist_500Medium.ttf'
      const font = readFileSync(require.resolve(`@expo-google-fonts/geist/${folder}`)).toString('base64')
      return `@font-face { font-family: TestGeist; font-weight: ${weight}; src: url(data:font/ttf;base64,${font}); }`
    }).join('\n')
    const displayFont = readFileSync(require.resolve('@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf')).toString('base64')
    const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    stylesheet = `${compiled.css}\n${fonts}\n@font-face { font-family: TestSpaceGrotesk; font-weight: 500; src: url(data:font/ttf;base64,${displayFont}); }\n:root { ${variables}; --font-sans: TestGeist; --font-mono: TestMono; --font-display: TestSpaceGrotesk; }`
  })
  afterEach(() => { vi.useRealTimers(); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([320, 1024].flatMap(width => locales.flatMap(locale => Object.keys(previewKinds).map(kind => ({ width, locale, kind: kind as keyof typeof previewKinds })))))('keeps the $kind preview and each control inside the screen at $width in $locale', async ({ width, locale, kind }) => {
    setViewport(width)
    const { container } = render(<Thread locale={locale} width={width}>{card(previewKinds[kind]())}</Thread>)
    const page = await browser.newPage({ viewport: { width, height: 1600 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(() => {
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        const visible = (element: Element) => { const rect = element.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 }
        const box = (element: Element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, height: rect.height, name: element.getAttribute('aria-label') ?? element.textContent!.slice(0, 24) } }
        const clipped = [...document.querySelectorAll('[data-preview-item-meta]')].filter(meta => {
          const range = document.createRange()
          range.selectNodeContents(meta)
          const bounds = meta.getBoundingClientRect()
          return [...range.getClientRects()].some(rect => rect.left < bounds.left - 1 || rect.right > bounds.right + 1)
        }).length
        return { turn: { left: turn.left, right: turn.right }, clipped, overflow: document.documentElement.scrollWidth - innerWidth,
          buttons: [...document.querySelectorAll('button')].filter(visible).map(box),
          words: [...document.querySelectorAll('[data-conversation-block] :is(h3, h4, strong, s, small, p)')].filter(visible).map(box),
          primaries: [...document.querySelectorAll('[data-action-row] [data-variant="primary"]')].filter(visible).length }
      })
      expect(geometry.overflow).toBeLessThanOrEqual(0)
      expect(geometry.clipped).toBe(0)
      expect(geometry.primaries).toBe(1)
      for (const control of geometry.buttons) {
        expect(control.height, control.name).toBeGreaterThanOrEqual(43.5)
        expect(control.left, control.name).toBeGreaterThanOrEqual(geometry.turn.left - 12)
        expect(control.right, control.name).toBeLessThanOrEqual(geometry.turn.right + 12)
      }
      for (const words of geometry.words) expect(words.right, words.name).toBeLessThanOrEqual(geometry.turn.right + 1)
    } finally { await page.close() }
  })

  it.each([320, 1024].flatMap(width => locales.flatMap(locale => [undefined, ...countedActions].map(counted => ({ width, locale, counted })))))('keeps approve, reject and edit in that order on the same line at $width in $locale with counted action $counted', async ({ width, locale, counted }) => {
    setViewport(width)
    const messages = locale === 'en' ? en : pt
    const { container } = render(<Thread locale={locale} width={width}>{card(counted ? { ...makeCreateHabitsPreview(), actionKey: counted } : operation)}</Thread>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const row = await page.evaluate(() => {
        const row = [...document.querySelectorAll<HTMLElement>('[data-action-row]')].find(row => row.querySelectorAll('button').length === 3)!
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        return { turnLeft: turn.left, turnRight: turn.right, buttons: [...row.querySelectorAll('button')].map(button => {
          const bounds = button.getBoundingClientRect()
          return { label: button.getAttribute('aria-label') ?? button.textContent, variant: button.getAttribute('data-variant'), top: bounds.top, left: bounds.left, right: bounds.right, height: bounds.height }
        }) }
      })
      expect(row.buttons.map(button => button.variant)[0]).toBe('primary')
      expect(row.buttons.slice(1).map(button => button.label)).toEqual([messages.chat.operation.reject, messages.chat.operation.edit])
      if (width >= 1024) for (const button of row.buttons) expect(Math.abs(button.top + button.height / 2 - (row.buttons[0]!.top + row.buttons[0]!.height / 2))).toBeLessThanOrEqual(1)
      for (const button of row.buttons) {
        expect(button.left).toBeGreaterThanOrEqual(row.turnLeft - 12)
        expect(button.right).toBeLessThanOrEqual(row.turnRight + 12)
        expect(button.height).toBeGreaterThanOrEqual(43.5)
      }
      for (const control of await page.locator('[data-action-row] .orbit-pill-action[aria-label]').all()) {
        await control.evaluate(element => element.scrollIntoView({ block: 'center' }))
        const hit = await control.evaluate(readControlHitArea)
        expect(hit.width).toBeGreaterThanOrEqual(48)
        expect(hit.height).toBeGreaterThanOrEqual(48)
        expect(hit.checks).toEqual([true, true, true, true])
      }
    } finally { await page.close() }
  })

  it.each([320, 1024].flatMap(width => locales.flatMap(locale => ['pending', 'done', 'failed', 'stale'].map(state => ({ width, locale, state })))))('draws a $state change as a band or a quiet block on the thread margin at $width in $locale', async ({ width, locale, state }) => {
    setViewport(width)
    const savedState = state === 'stale' ? { stale: true } : state === 'pending' ? undefined : { status: state as 'done' | 'failed', canRetry: true }
    const { container } = render(<Thread locale={locale} width={width}>{card(makeCreateHabitsPreview(2), { savedState, onRefresh: vi.fn() })}</Thread>)
    const page = await browser.newPage({ viewport: { width, height: 1200 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(() => {
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        const frame = document.querySelector<HTMLElement>('[data-conversation-block]')!
        const shown = getComputedStyle(frame).display === 'contents' ? frame.firstElementChild! : frame
        const heading = frame.querySelector('h3, [role="heading"]')!.getBoundingClientRect()
        const reach = Math.max(...[...frame.querySelectorAll('*')].map(element => element.getBoundingClientRect()).filter(rect => rect.width > 0).map(rect => rect.right))
        return { turnLeft: turn.left, band: shown.getAttribute('data-scene') === 'band', headingLeft: heading.left, headingRight: heading.right, turnRight: turn.right,
          mono: [...frame.querySelectorAll('*')].some(element => /mono/i.test(getComputedStyle(element).fontFamily)), reach }
      })
      expect(geometry.band).toBe(state === 'pending')
      expect(geometry.headingLeft).toBeCloseTo(geometry.turnLeft, 1)
      expect(geometry.headingRight).toBeLessThanOrEqual(geometry.turnRight + 0.5)
      expect(geometry.mono).toBe(false)
      expect(geometry.reach).toBeLessThanOrEqual(geometry.band ? Infinity : geometry.turnRight + 8.5)
    } finally { await page.close() }
  })

  it.each([320, 1024].flatMap(width => locales.flatMap(locale => ['pending', 'done', 'acting'].map(state => ({ width, locale, state })))))('keeps a long habit name and its action apart at $width in $locale while $state', async ({ width, locale, state }) => {
    setViewport(width)
    const messages = locale === 'en' ? en : pt
    const name = locale === 'en'
      ? 'Read the books I chose to learn about all the places and people around the world before breakfast every morning'
      : 'Ler os livros que escolhi para aprender sobre todos os lugares e pessoas ao redor do mundo antes do café da manhã'
    const preview = makeCreateHabitsPreview(2)
    preview.items = preview.items!.map((item, index) => index === 0 ? { ...item, entityName: name, fields: item.fields.map(field => ({ ...field, entityName: name, newValue: name })) } : item)
    const actionName = state === 'done' ? new IntlMessageFormat(messages.chat.action.openEntity, locale).format({ name }) as string : `${messages.chat.operation.remove} ${name}`
    const onConfirmExecute = state === 'acting' ? vi.fn(() => new Promise(() => {})) : vi.fn().mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success', 'Success']) })
    const { container } = render(<Thread locale={locale} width={width}>{card(preview, { onOpenTarget: vi.fn(), onConfirmExecute })}</Thread>)
    if (state !== 'pending') {
      fireEvent.click(container.querySelector('button[data-variant="primary"]')!)
      await waitFor(() => expect(screen.getAllByText(messages.blockFrame.status[state as 'done' | 'acting']).length).toBeGreaterThan(0))
    }
    const page = await browser.newPage({ viewport: { width, height: 1200 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(({ name, actionName }) => {
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        const label = [...document.querySelectorAll<HTMLElement>('[data-personal-text]')].find(element => element.textContent === name)!.getBoundingClientRect()
        const action = [...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === actionName)!.getBoundingClientRect()
        return { turnLeft: turn.left, turnRight: turn.right, left: label.left, right: label.right, top: label.top, bottom: label.bottom,
          buttons: [{ left: action.left, right: action.right, top: action.top, bottom: action.bottom }], overflow: document.documentElement.scrollWidth - innerWidth }
      }, { name, actionName })
      expect(geometry.overflow).toBeLessThanOrEqual(0)
      expect(geometry.left).toBeGreaterThanOrEqual(geometry.turnLeft - 0.5)
      expect(geometry.right).toBeLessThanOrEqual(geometry.turnRight + 0.5)
      for (const button of geometry.buttons) {
        const apart = button.left >= geometry.right - 0.5 || button.right <= geometry.left + 0.5 || button.top >= geometry.bottom - 0.5 || button.bottom <= geometry.top + 0.5
        expect(apart).toBe(true)
        expect(button.right).toBeLessThanOrEqual(geometry.turnRight + 12)
      }
    } finally { await page.close() }
  })

  it.each([320, 1024].flatMap(width => locales.flatMap(locale => [true, false].map(done => ({ width, locale, done })))))('breaks the task summary only between words and keeps it inside the card at $width in $locale when done is $done', async ({ width, locale, done }) => {
    setViewport(width)
    const messages = locale === 'en' ? en : pt
    const onConfirmExecute = vi.fn().mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success']) })
    const { container } = render(<Thread locale={locale} width={width}>{card(makeTicketTaskPreview(), { onOpenTarget: vi.fn(), onConfirmExecute })}</Thread>)
    if (done) {
      fireEvent.click(container.querySelector('button[data-variant="primary"]')!)
      await waitFor(() => expect(screen.getByText(messages.blockFrame.status.done)).toBeInTheDocument())
    }
    const page = await browser.newPage({ viewport: { width, height: 1400 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const result = await page.evaluate(() => {
        const meta = document.querySelector<HTMLElement>('[data-preview-item-meta]')!
        const text = meta.firstChild!
        const range = document.createRange()
        const breaks: string[] = []
        let previousTop: number | undefined
        for (let index = 0; index < text.textContent!.length; index++) {
          range.setStart(text, index)
          range.setEnd(text, index + 1)
          const rect = range.getClientRects()[0]
          if (!rect) continue
          if (previousTop !== undefined && rect.top > previousTop + 1) breaks.push(text.textContent!.slice(Math.max(0, index - 1), index + 1))
          previousTop = rect.top
        }
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        return { text: meta.textContent!, breaks, right: meta.getBoundingClientRect().right, turnRight: turn.right, overflow: meta.scrollWidth - meta.clientWidth }
      })
      expect(result.text.replace(/\u00a0/g, ' ')).toContain(TICKET_TASK_DESCRIPTION)
      expect(result.overflow).toBeLessThanOrEqual(1)
      expect(result.right).toBeLessThanOrEqual(result.turnRight + 0.5)
      for (const pair of result.breaks) expect([' ', '\u00a0'], `line break inside ${JSON.stringify(pair)}`).toContain(pair[0])
    } finally { await page.close() }
  })

  it.each([320, 1024].flatMap(width => locales.map(locale => ({ width, locale }))))('keeps the three parent choices whole at $width in $locale', async ({ width, locale }) => {
    setViewport(width)
    const { container } = render(<Thread locale={locale} width={width}>{card(makeParentChoicePreview(1))}</Thread>)
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    const page = await browser.newPage({ viewport: { width, height: 1800 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(() => {
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        const controls = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].map(control => {
          const bounds = control.getBoundingClientRect()
          return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, height: bounds.height, overflow: control.scrollWidth - control.clientWidth }
        })
        return { turnLeft: turn.left, turnRight: turn.right, controls, pageOverflow: document.documentElement.scrollWidth - innerWidth }
      })
      expect(geometry.pageOverflow).toBeLessThanOrEqual(0)
      geometry.controls.forEach((control, index) => {
        expect(control.height).toBeGreaterThanOrEqual(48)
        expect(control.left).toBeGreaterThanOrEqual(geometry.turnLeft - 12)
        expect(control.right).toBeLessThanOrEqual(geometry.turnRight + 12)
        expect(control.overflow).toBeLessThanOrEqual(1)
        if (index) expect(control.top).toBeGreaterThanOrEqual(geometry.controls[index - 1]!.bottom - 0.5)
      })
    } finally { await page.close() }
  })

  it.each([320, 1024].flatMap(width => locales.flatMap(locale => ['goal', 'goal-disclosure', 'breakdown', 'actions'].map(surface => ({ width, locale, surface })))))('keeps the $surface controls whole and unclipped at $width in $locale', async ({ width, locale, surface }) => {
    setViewport(width)
    measureClampedPersonalText()
    const content = surface === 'actions' ? <ActionChips actions={[makeActionResult()]} onChipClick={vi.fn()} /> : surface === 'breakdown' ? <BreakdownSuggestion parentName="House routine" subHabits={breakdownSubHabits} onConfirmed={vi.fn()} onCancelled={vi.fn()} /> : <GoalListCard goalList={goalListCardFixture} onOpenGoal={vi.fn()} />
    const { container } = render(<Thread locale={locale} width={width}>{content}</Thread>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="overflow-x:clip">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(() => {
        const turn = document.querySelector('.cv-turn')!.getBoundingClientRect()
        const buttons = [...document.querySelectorAll('button')].filter(button => button.getBoundingClientRect().width > 0).map(button => {
          const bounds = button.getBoundingClientRect()
          let clipped = false
          for (let ancestor = button.parentElement; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor)
            const box = ancestor.getBoundingClientRect()
            if ((style.overflowX !== 'visible' && ancestor !== document.body && ancestor.tagName !== 'HTML') && (box.left > bounds.left + 0.5 || box.right < bounds.right - 0.5)) clipped = true
          }
          return { name: button.getAttribute('aria-label') ?? button.textContent!.slice(0, 24), left: bounds.left, right: bounds.right, height: bounds.height, clipped }
        })
        return { turnLeft: turn.left, turnRight: turn.right, buttons, pageOverflow: document.documentElement.scrollWidth - innerWidth }
      })
      expect(geometry.buttons.length).toBeGreaterThan(0)
      expect(geometry.pageOverflow).toBeLessThanOrEqual(0)
      for (const button of geometry.buttons) {
        expect(button.clipped, button.name).toBe(false)
        expect(button.height, button.name).toBeGreaterThanOrEqual(43.5)
        expect(button.left, button.name).toBeGreaterThanOrEqual(geometry.turnLeft - 12)
        expect(button.right, button.name).toBeLessThanOrEqual(geometry.turnRight + 12)
      }
    } finally { await page.close() }
  })

  it.each([320, 412].flatMap(width => locales.flatMap(locale => [1, 2].map(textScale => ({ width, locale, textScale })))))('keeps long placement destinations within the preview at $width in $locale at text scale $textScale', async ({ width, locale, textScale }) => {
    const operation = makePlacementPreview()
    operation.items![0]!.placement!.destinationName = 'MorningRoutineWithoutSpaces'.repeat(8)
    const { container } = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt} timeZone="UTC"><div style={{ width, padding: 16 }}>
      <PendingOperationCard pendingOperation={operation} onRevise={vi.fn()} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} />
    </div></NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 1200 } })
    try {
      await page.setContent(`<style>${stylesheet} html { font-size: ${16 * textScale}px; }</style>${container.innerHTML}`)
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page.evaluate(() => {
        const frame = document.querySelector<HTMLElement>('[data-conversation-block]')!
        return frame.scrollWidth - frame.clientWidth
      })
      expect(overflow).toBeLessThanOrEqual(1)
    } finally { await page.close() }
  })

  it.each(locales.flatMap((locale) => deletionSubjects.flatMap((target) => [1, 12, 120].map((count) => ({ locale, ...target, count })))))('keeps the $subject deletion heading on one line for $count in $locale at 320', async ({ locale, capabilityId, actionKey, count, english, portuguese }) => {
    setViewport(320)
    const messages = locale === 'en' ? en : pt
    const pendingOperation = { ...makeDeleteHabitsPreview(count), capabilityId, actionKey }
    render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><PendingOperationCard pendingOperation={pendingOperation} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} /></NextIntlClientProvider>)
    fireEvent.click(screen.getAllByRole('button').find((button) => button.dataset.variant === 'primary')!)
    await waitFor(() => expect(document.querySelector('.orbit-sheet-title')).not.toBeNull())
    const page = await browser.newPage({ viewport: { width: 320, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${document.body.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(() => {
        const title = document.querySelector<HTMLElement>('.orbit-sheet-title')!
        const range = document.createRange()
        range.selectNodeContents(title)
        const bounds = range.getBoundingClientRect()
        const available = title.getBoundingClientRect()
        return { text: title.textContent, lines: new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size, width: bounds.width, available: available.width }
      })
      expect(geometry.text).not.toMatch(/\d/)
      const consequence = (locale === 'en' ? english : portuguese)[count === 1 ? 0 : 1]!.replace('#', String(count))
      const expectedBody = `${consequence} ${capabilityId.startsWith('habits.') ? (locale === 'en' ? 'For 30 days, you can ask Orbit to bring them back.' : 'Por 30 dias, você pode pedir ao Orbit para trazer de volta.') : locale === 'en' ? 'There is no way to restore this here.' : 'Não há como restaurar por aqui.'}`
      expect(screen.getByText(expectedBody)).toBeInTheDocument()
      expect(geometry.lines).toBe(1)
      expect(geometry.width).toBeLessThanOrEqual(geometry.available + 0.5)
    } finally { await page.close() }
  })

  it.each(locales.flatMap((locale) => [1, 3].map((count) => ({ locale, count }))))('collapses $count rejected items with the saved outcome in $locale', async ({ locale, count }) => {
    setViewport(412)
    const messages = locale === 'en' ? en : pt
    const pendingOperation = { ...operation, changeTargetCount: count, items: Array.from({ length: count }, (_, index) => ({ ...originalItem, itemId: `item-${index}`, entityName: `Habit ${index}` })) }
    const confirm = vi.fn()
    const revise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true } })
    render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><PendingOperationCard pendingOperation={pendingOperation} onRevise={revise} onRefresh={vi.fn()} onConfirmExecute={confirm} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: messages.chat.operation.reject }))
    const expected = locale === 'en' ? count === 1 ? 'The change was rejected. Nothing was saved.' : 'The 3 changes were rejected. Nothing was saved.' : count === 1 ? 'A mudança foi rejeitada. Nada foi salvo.' : 'As 3 mudanças foram rejeitadas. Nada foi salvo.'
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(expected))
    expect(screen.queryByText('Habit 0')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })
})

vi.mock('@/hooks/use-goals', () => ({ useGoals: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
