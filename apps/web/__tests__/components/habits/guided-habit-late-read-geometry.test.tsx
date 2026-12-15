import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined), set: vi.fn() }),
}))

const MONTHLY_AT_HALF_PAST_SEVEN = { read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:30', subHabits: [], checklistItems: [] }
const flow = en.habits.flow
let arrive: () => void

function stubApi() {
  const read = new Promise<Response>((done) => { arrive = () => done(Response.json(MONTHLY_AT_HALF_PAST_SEVEN)) })
  const routes: Record<string, () => Response | Promise<Response>> = {
    [API.habits.readPhrase]: () => read,
    [API.profile.get]: () => Response.json(createMockProfile({ timeZone: 'UTC' })),
    [API.tags.list]: () => Response.json([]),
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const respond = routes[path]
    return respond ? Promise.resolve(respond()) : Promise.reject(new Error(`Unexpected request: ${path}`))
  })
}

function CreateFlow({ height }: Readonly<{ height: number }>) {
  const formHelpers = useHabitForm({ initialData: { title: 'send money' } })
  const tags = useTagSelection()
  const fields: GuidedHabitFields = { tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [0, 15], onReminderTimesChange: vi.fn() }
  return (
    <div style={{ height, display: 'flex', flexDirection: 'column' }}>
      <GuidedHabitFlow mode="create" formHelpers={formHelpers} fields={fields} lockedGeneral={null} fromConversation={false} pending={false} saveError={null} createLabel="" onSubmit={vi.fn()} onClose={vi.fn()} />
    </div>
  )
}

let browserLaunch: BrowserLaunch | undefined
let browser: Browser
let stylesheet: string
registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
beforeAll(async () => {
  const source = resolve('app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
})
beforeEach(stubApi)
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

it.each([{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 1352, height: 915 }].flatMap((size) => (['when', 'time'] as const).map((step) => ({ ...size, step }))))(
  'moves no control of the $step step when the proposal of a late read arrives at $width by $height', async ({ width, height, step }) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || width >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const view = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><QueryClientProvider client={queryClient}><CreateFlow height={height} /></QueryClientProvider></NextIntlClientProvider>)
    const press = (name: string) => act(async () => { fireEvent.click(await screen.findByRole('button', { name })) })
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
      await press(flow.continue)
      await waitFor(() => expect(screen.getByRole('button', { name: flow.when.everyDay })).toBeEnabled())
      if (step === 'time') await press(flow.when.everyDay)
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(flow[step].question)
      const before = await places()
      act(() => arrive())
      await waitFor(() => expect(document.querySelectorAll('[data-proposed]')).toHaveLength(1))
      expect(await places()).toEqual(before)
    } finally { await page.close() }
  }, 60_000)
