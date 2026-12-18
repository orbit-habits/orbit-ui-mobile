import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { API } from '@orbit/shared/api'
import { createMockConfig, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { stubUpstream } from '@/__tests__/support/server-api'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }))

const daily = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }
let release: (answer?: object) => Promise<void>
const click = (element: HTMLElement) => act(async () => { fireEvent.click(element) })
const press = async (name: string, role = 'button') => click(await screen.findByRole(role, { name }))
const count = () => screen.getByRole('spinbutton', { name: 'habits.form.timesCount' })
const well = () => document.querySelector('[data-emoji-well]')!
const wrap = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
const createForm = <CreateHabitModal open onOpenChange={vi.fn()} initialTitle="Read" />

async function removeRepeat() {
  const habitType = await screen.findByRole('radio', { name: /^habits.form.typeHabit/ })
  await vi.waitFor(() => expect(habitType).toBeEnabled())
  await click(habitType)
  let fiber = Object.entries(habitType).find(([key]) => key.startsWith('__reactFiber'))![1]
  while (!fiber.memoizedProps?.formHelpers) fiber = fiber.return
  await act(async () => { (fiber.memoizedProps.formHelpers as HabitFormHelpers).setOneTime() })
}

async function chooseTwiceAWeek() {
  await press('habits.form.timesPerUnit', 'radio')
  await act(async () => { fireEvent.change(count(), { target: { value: '2' } }) })
}

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  let answerWith!: (answer: object) => void
  const held = new Promise<object>((resolve) => { answerWith = resolve })
  release = (answer = daily) => act(async () => { answerWith(answer) })
  stubUpstream(({ path }) => {
    if (path === API.habits.suggestSetup) return held.then((answer) => Response.json(answer))
    if (path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true }))
    if (path === API.config.get) return Response.json(createMockConfig())
    return Response.json(path.includes('/habit-') ? { ...makeHabitDetail(), id: path.slice(-7) } : [])
  })
})
afterEach(() => vi.unstubAllGlobals())

async function chooseWhileOrbitReads(form: React.ReactNode) {
  render(wrap(form))
  await removeRepeat()
  await press('habits.form.askAstra')
  await chooseTwiceAWeek()
  await release()
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'habits.form.emojiOpenPicker' })).toBeEnabled())
  expect(count()).toHaveValue(2)
}

it('keeps 2 times a week in the create form, leaves it unmarked and fills the untouched emoji', async () => {
  await chooseWhileOrbitReads(createForm)
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
  expect(count().closest('[data-proposed]')).toBeNull()
})

it('keeps 2 times a week in the edit form', async () => {
  await chooseWhileOrbitReads(<EditHabitModal open onOpenChange={vi.fn()} habit={createMockHabit({ id: 'habit-a', title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 })} />)
})

it('keeps the emoji picked before asking until the person asks Orbit for one', async () => {
  render(wrap(createForm))
  await removeRepeat()
  await press('habits.form.emojiOpenPicker')
  await click((await screen.findAllByRole('option', { name: 'habits.form.emoji: 🏃' }))[0]!)
  await vi.waitFor(() => expect(well()).toHaveTextContent('🏃'))
  await press('habits.form.askAstra')
  await release()
  expect(well()).toHaveTextContent('🏃')
  expect(well()).not.toHaveAttribute('data-proposed')
  await press('habits.form.suggestEmoji')
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
})
