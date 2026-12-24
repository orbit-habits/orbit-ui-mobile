import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { plainTitle } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingComplete } from '@/components/onboarding/onboarding-complete'

const mocks = vi.hoisted(() => ({ language: 'en' }))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))

interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode; unmount(): void }
const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<void>): Promise<void> } = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const trees: TestTree[] = []

interface Case { createdHabit?: string; remindersOff?: boolean; dueToday?: boolean; general?: boolean; skipped?: boolean; signedOut?: boolean; continuesToPro?: boolean }

async function mount(props: Case, onFinish = vi.fn()) {
  let tree!: TestTree
  await TestRenderer.act(() => {
    tree = TestRenderer.create(<OnboardingComplete createdHabit={props.createdHabit ?? 'Read'} remindersOff={props.remindersOff ?? false} skipped={props.skipped ?? false}
      signedOut={props.signedOut ?? false} continuesToPro={props.continuesToPro} dueToday={props.dueToday ?? true} general={props.general ?? false} onFinish={onFinish} />)
  })
  trees.push(tree)
  const hosts = tree.root.findAll((node) => typeof node.type === 'string')
  const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
  return {
    onFinish,
    title: hosts.filter((node) => node.type === 'View' && node.props.accessibilityRole === 'header').map((node) => node.props.accessibilityLabel as string).at(-1),
    said: hosts.filter((node) => node.type === 'Text').map(textOf).join(' '),
    buttons: hosts.filter((node) => node.props.accessibilityRole === 'button'),
    textOf,
  }
}

afterEach(async () => { await TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() }) })

describe.each([{ language: 'en', messages: en }, { language: 'pt-BR', messages: ptBR }] as const)('the end of the first habit in $language', ({ language, messages }) => {
  const done = messages.onboarding.flow.done
  const line = (text: string) => text.replaceAll('|', ' ')
  const heard = (text: string) => plainTitle(text)
  const said = (view: { said: string }, text: string) => view.said.replace(/\s+/g, ' ').includes(line(text))
  const act = () => { mocks.language = language }

  it.each([true, false])('names the habit as on the list of today, with no line for Astra, when signedOut=%s', async (signedOut) => {
    act()
    const view = await mount({ signedOut })
    expect(view.title).toBe(heard(done.title))
    expect(said(view, done.body)).toBe(true)
    expect(view.said).not.toContain(done.signedOutTitle)
    expect(Object.keys(done)).not.toContain('tellAstra')
  })

  it('tells how to mark the habit done with its circle, with the same words as the drawing', () => {
    expect(done.body).toBe(language === 'en' ? 'When you do it, tap the circle next to it to mark it done.' : 'Quando fizer, toque no círculo ao lado dele para marcar como feito.')
    expect(done.remindersOffBody.startsWith(done.body)).toBe(true)
  })

  it('sends a signed-out person to sign in with one action', async () => {
    act()
    const view = await mount({ signedOut: true })
    expect(view.buttons.map((node) => view.textOf(node))).toEqual([done.signIn])
    await TestRenderer.act(() => { (view.buttons[0]!.props.onPress as () => void)() })
    expect(view.onFinish).toHaveBeenCalledOnce()
  })

  it('shows one plain Continue when the Pro step follows', async () => {
    act()
    const view = await mount({ continuesToPro: true })
    expect(view.buttons.map((node) => view.textOf(node))).toEqual([messages.onboarding.flow.continue])
  })

  it('tells a skipped signed-out run that it skipped, and sends it to sign in', async () => {
    act()
    const view = await mount({ createdHabit: '', skipped: true, signedOut: true })
    expect(view.title).toBe(heard(done.skippedSignedOutTitle))
    expect(said(view, done.skippedSignedOutBody)).toBe(true)
    expect(view.buttons.map((node) => view.textOf(node))).toEqual([done.signIn])
    expect(view.said).not.toContain(done.skippedBody)
    expect(view.said).not.toContain(done.signedOutTitle)
  })

  it('sends a skipped signed-in run to the day, and says so', async () => {
    act()
    const view = await mount({ createdHabit: '', skipped: true })
    expect(view.title).toBe(heard(done.skippedTitle))
    expect(said(view, done.skippedBody)).toBe(true)
    expect(view.buttons.map((node) => view.textOf(node))).toEqual([done.seeDay])
  })

  it('never claims a habit is in the day when it is not due today', async () => {
    act()
    const view = await mount({ dueToday: false })
    expect(view.title).toBe(heard(done.notTodayTitle))
    expect(said(view, done.notTodayBody)).toBe(true)
    expect(view.title).not.toBe(heard(done.title))
  })

  it('names the reminders-off outcome for a habit that waits for another day', async () => {
    act()
    const view = await mount({ dueToday: false, remindersOff: true })
    expect(said(view, done.notTodayRemindersOffBody)).toBe(true)
    expect(view.said.trim().endsWith(line(done.notTodayBody))).toBe(false)
  })

  it('never offers a reminder to a habit with no set days', async () => {
    act()
    const view = await mount({ dueToday: false, remindersOff: true, general: true })
    expect(view.title).toBe(heard(done.generalTitle))
    expect(said(view, done.generalBody)).toBe(true)
    expect(view.said).not.toContain(done.notTodayRemindersOffBody)
  })

  it('reports the local draft first when a general habit is built signed out', async () => {
    act()
    const view = await mount({ dueToday: false, remindersOff: true, general: true, signedOut: true })
    expect(view.title).toBe(heard(done.signedOutTitle))
    expect(said(view, done.signedOutBody)).toBe(true)
    expect(view.said).not.toContain(done.generalBody)
  })

  it('names the no-reminders outcome for a habit that is in the day, with the circle to tap', async () => {
    act()
    const view = await mount({ remindersOff: true })
    expect(view.title).toBe(heard(done.title))
    expect(said(view, done.remindersOffBody)).toBe(true)
    expect(view.said.trim().endsWith(line(done.body))).toBe(false)
  })
})
