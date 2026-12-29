import React, { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nextProvider, useTranslation } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockGoal, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { getGoalFlowStepError, type GoalStepHint } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { __getFocusedNativeTag, __getNativeHost } from '@/test-mocks/react-native'
import { FreshStartGuided } from '@/app/(tabs)/profile/_components/fresh-start-flow'
import { EditNameScreen } from '@/app/(tabs)/profile/_components/edit-name-screen'
import { GoalSentence } from '@/components/goals/goal-sentence'
import { GoalProgressSentence } from '@/components/goals/goal-progress-sentence'

interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode }
vi.unmock('react-i18next')

const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<void>): Promise<void> } = require('react-test-renderer')

async function render(language: string, node: React.ReactNode, seed?: (client: QueryClient) => void): Promise<TestTree> {
  await testI18n.changeLanguage(language)
  let tree!: TestTree
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  seed?.(client)
  await TestRenderer.act(async () => { tree = TestRenderer.create(<QueryClientProvider client={client}><I18nextProvider i18n={testI18n}>{node}</I18nextProvider></QueryClientProvider>); await Promise.resolve() })
  return tree
}

const hosts = (tree: TestTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
const field = (tree: TestTree, label: string) => hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label)!
const press = async (tree: TestTree, label: string) => {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && textOf(node) === label)!
  await TestRenderer.act(async () => { (button.props.onPress as () => void)(); await Promise.resolve() })
}
const type = async (input: TestNode, text: string) => TestRenderer.act(async () => { (input.props.onChangeText as (value: string) => void)(text); await Promise.resolve() })
const alerts = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert').map(textOf)
const focusedLabel = () => __getNativeHost(__getFocusedNativeTag() ?? -1)?.props.accessibilityLabel

function expectFieldError(tree: TestTree, label: string, text: string) {
  expect(alerts(tree)).toContain(text)
  expect(field(tree, label).props.accessibilityHint).toContain(text)
  expect(focusedLabel()).toBe(label)
}

function FreshStart() {
  const [confirmText, setConfirmText] = useState('')
  return <FreshStartGuided outcome={null} step="confirm" deletedItems={[]} preservedItems={[]} confirmText={confirmText} onConfirmTextChange={setConfirmText} loading={false} error="" onContinue={vi.fn()} onBack={vi.fn()} onClose={vi.fn()} onReset={vi.fn()} onOpenToday={vi.fn()} />
}

function GoalAmount() {
  const { t } = useTranslation()
  const [draft, setDraft] = useState({ description: 'Read 12 books', targetValue: '', unit: 'books', deadline: '' })
  const [hint, setHint] = useState<GoalStepHint | null>(null)
  const port = { goalType: 'Standard' as const, ...draft, setDescription: vi.fn(), setTargetValue: (targetValue: string) => { setHint(null); setDraft((current) => ({ ...current, targetValue })) }, setUnit: vi.fn(), setDeadline: vi.fn() }
  const submit = () => {
    const error = getGoalFlowStepError('amount', draft, 'en')
    setHint(error ? { field: error.field, message: t(error.key), request: (hint?.request ?? 0) + 1 } : null)
  }
  const flow = { current: { step: 'amount' as const, trail: [], direction: 1 as const }, steps: ['what' as const, 'amount' as const], position: { position: 2, total: 2 }, canGoBack: true, advance: vi.fn(), back: vi.fn(), open: vi.fn() }
  return <GoalSentence mode="create" draft={port} flow={flow} hint={hint} submit={submit} save={{ label: 'Save', onPress: vi.fn(), loading: false }} requestClose={vi.fn()} />
}

describe.each([{ language: 'en', messages: en }, { language: 'pt-BR', messages: ptBR }] as const)('a wrong field says it below itself and takes the focus in $language', ({ language, messages }) => {
  it('Fresh start marks a wrong word on its field and clears it when the person types', async () => {
    const tree = await render(language, <FreshStart />)
    const label = messages.profile.freshStart.confirmInstruction
    expect(field(tree, label).props.returnKeyType).toBe('done')
    await type(field(tree, label), 'orbti')
    await press(tree, messages.profile.freshStart.deleteData)
    expectFieldError(tree, label, messages.profile.freshStart.confirmInstruction)
    expect(field(tree, label).props.value).toBe('orbti')
    await type(field(tree, label), 'orbt')
    expect(alerts(tree)).toEqual([])
  })

  it('an empty name says it below the name field, and the keyboard starts each word with a capital', async () => {
    const tree = await render(language, <EditNameScreen open onClose={vi.fn()} />, (client) => client.setQueryData(profileKeys.detail(), createMockProfile({ name: '', email: 'ana@example.com' })))
    const label = messages.profile.editName.label
    expect(field(tree, label).props).toMatchObject({ autoCapitalize: 'words', returnKeyType: 'done', maxLength: 50 })
    await press(tree, messages.common.save)
    expectFieldError(tree, label, messages.profile.editName.required)
  })

  it('an empty goal amount says it on the number and takes the focus', async () => {
    const tree = await render(language, <GoalAmount />)
    const label = messages.goals.form.targetValueQuestion
    expect(field(tree, label).props.returnKeyType).toBe('next')
    expect(field(tree, messages.goals.form.unitQuestion).props.returnKeyType).toBe('next')
    await press(tree, messages.habits.flow.continue)
    expectFieldError(tree, label, messages.goals.form.targetValueRequired)
  })

  it('an empty progress amount says it on the number and takes the focus, and the note saves on Enter', async () => {
    const tree = await render(language, <GoalProgressSentence goal={createMockGoal({ currentValue: 3, targetValue: 12 })} refetch={vi.fn()} onClose={vi.fn()} />)
    const label = messages.goals.form.progressQuestion
    expect(field(tree, label).props.returnKeyType).toBe('done')
    const note = field(tree, messages.goals.progressNote)
    expect(note.props.returnKeyType).toBe('done')
    expect(note.props.onSubmitEditing).toBeTypeOf('function')
    await type(field(tree, label), '')
    await TestRenderer.act(async () => { (field(tree, messages.goals.progressNote).props.onSubmitEditing as () => void)(); await Promise.resolve() })
    expectFieldError(tree, label, messages.goals.form.progressValueInvalid)
  })
})
