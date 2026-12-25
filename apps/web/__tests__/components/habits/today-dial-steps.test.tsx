import { afterEach, beforeEach, expect, it } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import type { Profile } from '@orbit/shared'
import { renderHabitList, server, startHabitListApi, stopHabitListApi } from '@/__tests__/support/habit-list-api'
import { useUIStore } from '@/stores/ui-store'

const TODAY = '2026-09-12'
const moons = () => [...document.querySelectorAll('.k-moon.k-step')]
const habitOfTheDay = () => createMockHabitScheduleItem({ id: '00000000-0000-4000-8000-000000000001', title: 'Walk', dueDate: TODAY, scheduledDates: [TODAY], instances: [{ date: TODAY, status: 'Pending', logId: null }] })
const nameOf = (key: string) => `today.setupChecklist.items.${key}`

beforeEach(async () => {
  useUIStore.persist.setOptions({ name: 'orbit-ui-store' })
  localStorage.setItem('orbit-ui-store', JSON.stringify({ state: { setupChecklistDismissed: false }, version: 6 }))
  await useUIStore.persist.rehydrate()
  startHabitListApi(`${TODAY}T09:00:00.000Z`)
  server.habits = [habitOfTheDay()]
  server.profile = createMockProfile({ timeZone: 'UTC', hasProAccess: false, isTrialActive: false, hasCompletedOnboarding: true, hasCompletedOnboardingChecklist: false, hasCreatedFirstHabit: false, hasTriedAstra: false, language: 'en', themePreference: 'dark' }) as Profile
})
afterEach(async () => {
  useUIStore.getState().setShowCreateModal(false)
  useUIStore.getState().setAstraConversationOpen(false)
  await stopHabitListApi()
})

it('puts the three first steps on the dial as moons, each with its name, and opens the place of a step on its check', async () => {
  await renderHabitList({ view: 'today' })
  await waitFor(() => expect(moons()).toHaveLength(3))
  for (const key of ['createHabit', 'logHabit', 'tryAstra']) expect(moons().some((moon) => moon.textContent.includes(nameOf(key)))).toBe(true)
  expect(moons().every((moon) => !moon.classList.contains('k-done'))).toBe(true)
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: `habits.logHabit: ${nameOf('createHabit')}` })) })
  expect(useUIStore.getState().showCreateModal).toBe(true)
  act(() => { useUIStore.getState().setShowCreateModal(false) })
  const astra = moons().find((moon) => moon.textContent.includes(nameOf('tryAstra')))!
  await act(async () => { fireEvent.click(astra) })
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: `habits.logHabit: ${nameOf('tryAstra')}` })) })
  expect(useUIStore.getState().astraConversationOpen).toBe(true)
})

it('opens the place of a step in front with a press on its words', async () => {
  await renderHabitList({ view: 'today' })
  await waitFor(() => expect(moons()).toHaveLength(3))
  const words = () => moons().find((moon) => moon.textContent.includes(nameOf('createHabit')))!.querySelector('[data-dial-open]')!
  await act(async () => { fireEvent.click(words()) })
  if (!useUIStore.getState().showCreateModal) await act(async () => { fireEvent.click(words()) })
  expect(useUIStore.getState().showCreateModal).toBe(true)
})

it('marks the step that the account has done', async () => {
  server.profile = createMockProfile({ timeZone: 'UTC', hasProAccess: false, isTrialActive: false, hasCompletedOnboarding: true, hasCompletedOnboardingChecklist: false, hasCreatedFirstHabit: true, hasTriedAstra: false, language: 'en', themePreference: 'dark' }) as Profile
  await renderHabitList({ view: 'today' })
  await waitFor(() => expect(moons()).toHaveLength(3))
  const done = moons().filter((moon) => moon.classList.contains('k-done')).map((moon) => moon.textContent)
  expect(done).toHaveLength(1)
  expect(done[0]).toContain(nameOf('createHabit'))
})

it('gives the focus back to the More button after Escape closes its menu', async () => {
  await import('@/components/ui/dropdown-menu-content')
  await renderHabitList({ view: 'today' })
  const more = await screen.findByRole('button', { name: 'habits.actions.more' })
  more.focus()
  await act(async () => { fireEvent.click(more) })
  const item = (await screen.findAllByRole('menuitem', { hidden: true }))[0]!
  await act(async () => { fireEvent.keyDown(item, { key: 'Escape' }) })
  await waitFor(() => expect(screen.queryByRole('menu', { hidden: true })).not.toBeInTheDocument())
  await waitFor(() => expect(more).toHaveFocus())
})
