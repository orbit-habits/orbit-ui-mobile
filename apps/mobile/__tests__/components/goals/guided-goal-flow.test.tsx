import React from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import { createMockGoal, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { GoalMade } from '@/components/goals/guided/goal-made'
import { GoalPage } from '@/components/goals/goal-page'
import { Desk } from '@/components/kit/desk'
import { useAuthStore } from '@/stores/auth-store'
import { Text } from 'react-native'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), usePathname: () => '/progress/goals/goal-1', useRouter: () => ({ push: vi.fn() }) }))

let queryClient: QueryClient
let tree: ReactTestRenderer
const api = { goal: createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 12, progressPercentage: 100 }) }

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 12, progressPercentage: 100 })
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    if (url.pathname === API.goals.detail('goal-1')) return Promise.resolve(Response.json({ goal: { ...api.goal, progressHistory: [] }, metrics: { progressPercentage: 100, velocityPerDay: 0, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'on_track', habitAdherence: [] } }))
    if (url.pathname === API.goals.list || url.pathname === API.habits.list) return Promise.resolve(Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 1 }))
    return Promise.resolve(Response.json({}, { status: 404 }))
  })
})
afterEach(async () => {
  await renderer.act(() => { tree.unmount() })
  queryClient.clear()
  vi.unstubAllGlobals()
})

const settle = () => renderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
async function show(node: React.ReactNode) {
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>) })
  await settle()
}
const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const texts = () => hosts().filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children)).join(' ')
const named = (name: string): ReactTestInstance | undefined => hosts().find((node) => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === name || renderedText(node.props.children) === name))
const press = async (name: string) => {
  const target = named(name)
  if (!target) throw new Error(`No control named "${name}". Controls: ${hosts().filter((node) => typeof node.props.onPress === 'function').map((node) => (node.props.accessibilityLabel as string | undefined) ?? renderedText(node.props.children)).join(' | ')}`)
  await renderer.act(() => { (target.props.onPress as () => void)() })
  await settle()
}
const field = (name: string) => hosts().find((node) => typeof node.props.onChangeText === 'function' && node.props.accessibilityLabel === name)
const type = async (name: string, value: string) => {
  const target = field(name)
  if (!target) throw new Error(`No field named "${name}"`)
  await renderer.act(() => { (target.props.onChangeText as (text: string) => void)(value) })
}
const word = (part: string, value: string) => testI18n.t('goalSentence.change', { part, value })

async function toAmount() {
  await show(<CreateGoalSheet open onClose={vi.fn()} onOpenGoal={vi.fn()} />)
  await type(en.goals.form.title, 'Read 12 books')
  await press(en.habits.flow.continue)
}

describe('the goal flow on the phone', () => {
  it('asks for the goal first and names the missing title when Continue has no answer', async () => {
    await show(<CreateGoalSheet open onClose={vi.fn()} />)
    await press(en.habits.flow.continue)
    expect(texts()).toContain(en.goals.form.titleRequired)
  })

  it('gives a title that is opened from the sentence its Continue, which refuses an empty title', async () => {
    await toAmount()
    await press(word(en.goals.flow.summary.what, 'Read 12 books'))
    await type(en.goals.form.title, '')
    await press(en.habits.flow.continue)
    expect(texts()).toContain(en.goals.form.titleRequired)
    await type(en.goals.form.title, 'Read 20 books')
    await press(en.habits.flow.continue)
    expect(field(en.goals.form.unitQuestion)).toBeDefined()
  })

  it('reads the target as 0 while no amount is typed, and as the number and the unit when they are', async () => {
    await toAmount()
    expect(named(word(en.goals.flow.summary.amount, '0'))).toBeDefined()
    await type(en.goals.form.unitQuestion, 'books')
    await press(en.goals.form.targetMore)
    expect(named(word(en.goals.flow.summary.amount, '1 books'))).toBeDefined()
  })

  it('holds a unit field on the amount step, and names the missing amount on Continue', async () => {
    await toAmount()
    expect(field(en.goals.form.unitQuestion)).toBeDefined()
    await press(en.habits.flow.continue)
    expect(hosts().some((node) => node.props.accessibilityRole === 'alert')).toBe(true)
    expect(named(word(en.goals.flow.summary.amount, '0'))).toBeDefined()
  })

  it('offers every deadline to a person whose account has no time zone', async () => {
    useAuthStore.setState({ isAuthenticated: true })
    onTestFinished(() => { useAuthStore.setState({ isAuthenticated: false }) })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    await toAmount()
    await type(en.goals.form.unitQuestion, 'books')
    await press(en.goals.form.targetMore)
    await press(en.habits.flow.continue)
    for (const choice of [en.goals.flow.deadline.monthEnd, en.goals.flow.deadline.yearEnd]) {
      expect((named(choice)!.props.accessibilityState as { disabled?: boolean }).disabled, choice).toBeFalsy()
    }
  })

  it('reaches the summary with one word for each part, and Create goal as its only way on', async () => {
    await toAmount()
    await type(en.goals.form.unitQuestion, 'books')
    await press(en.goals.form.targetMore)
    await press(en.habits.flow.continue)
    await press(en.goals.flow.deadline.none)
    await press(en.goals.form.typeStandard)
    await press(en.habits.flow.continue)
    expect(named(en.goals.create)).toBeDefined()
    for (const part of [en.goals.flow.summary.what, en.goals.flow.summary.amount, en.goals.flow.summary.deadline, en.goals.flow.summary.track]) {
      expect(hosts().some((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith(`Change ${part}:`))).toBe(true)
    }
    expect(hosts().some((node) => node.props.testID === 'desk')).toBe(false)
  })
})

describe('leaving the goal flow on the phone', () => {
  it('closes from the top of an untouched flow', async () => {
    const close = vi.fn()
    await show(<CreateGoalSheet open onClose={close} />)
    await press(en.habits.flow.close)
    expect(close).toHaveBeenCalledOnce()
  })
})

describe('the ways of a desk with no answers', () => {
  it('stand on the page with its margin, not on a desk', async () => {
    await show(<Desk ways={<Text>Continue</Text>}>{null}</Desk>)
    expect(hosts().some((node) => node.props.testID === 'desk')).toBe(false)
    const page = hosts().find((node) => typeof node.props.style === 'object' && !Array.isArray(node.props.style) && (node.props.style as { paddingLeft?: number }).paddingLeft !== undefined && renderedText(node.props.children).includes('Continue'))!
    const style = page.props.style as { paddingLeft: number; paddingRight: number }
    expect(style.paddingLeft).toBeGreaterThan(0)
    expect(style.paddingRight).toBe(style.paddingLeft)
  })

  it('go onto the desk when the step has answers', async () => {
    await show(<Desk ways={<Text>Continue</Text>}><Text>answer</Text></Desk>)
    expect(hosts().some((node) => node.props.testID === 'desk')).toBe(true)
  })
})

describe('the screen of a made goal', () => {
  it.each([['en', en], ['pt-BR', ptBR]] as const)('names the goal and its deadline, and offers to open it or to make another in %s', async (locale, messages) => {
    await testI18n.changeLanguage(locale)
    const open = vi.fn()
    const another = vi.fn()
    await show(<GoalMade title="Read 12 books" deadline="2027-03-01" change="created" opensGoal onPrimary={open} onCreateAnother={another} />)
    expect(texts()).toContain('Read 12 books')
    await press(messages.result.goal.open)
    await press(messages.result.goal.another)
    expect(open).toHaveBeenCalledOnce()
    expect(another).toHaveBeenCalledOnce()
    await testI18n.changeLanguage('en')
  })

  it('offers Continue when the goal has no page to open', async () => {
    await show(<GoalMade title="Read 12 books" deadline="" change="updated" opensGoal={false} onPrimary={vi.fn()} />)
    expect(named(en.habits.flow.continue)).toBeDefined()
    expect(named(en.result.goal.another)).toBeUndefined()
  })
})

describe('the goal that reached its target', () => {
  it('asks to finish it or to wait, and the question goes away on Not now', async () => {
    await show(<GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" />)
    await vi.waitFor(async () => { await settle(); expect(named(en.progressScreen.goals.finish)).toBeDefined() })
    expect(texts()).toContain(en.progressScreen.goals.targetReached.replace('|', ' '))
    await press(en.common.notNow)
    expect(named(en.progressScreen.goals.finish)).toBeUndefined()
    expect(texts()).toContain('Read 12 books')
  })
})
