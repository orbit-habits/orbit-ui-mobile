import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { getGoalFlowStepError, type GoalStepHint } from '@orbit/shared/utils'
import { holdAccount } from '@/__tests__/support/account-change'
import { FreshStartFlow } from '@/app/(app)/profile/_components/fresh-start-flow'
import { EditNameScreen } from '@/app/(app)/profile/_components/edit-name-screen'
import { GoalSentence } from '@/components/goals/goal-sentence'
import { GoalProgressSentence } from '@/components/goals/goal-progress-sentence'

const locales = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const

function mount(locale: string, messages: typeof en, node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages}>{node}</NextIntlClientProvider></QueryClientProvider>)
}

function expectFieldError(field: HTMLElement, text: string) {
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveAccessibleDescription(text)
  expect(field).toHaveFocus()
}

function FreshStart() {
  const [confirmText, setConfirmText] = useState('')
  return <FreshStartFlow step="confirm" deletedItems={[]} preservedItems={[]} confirmText={confirmText} onConfirmTextChange={setConfirmText} loading={false} error="" offline={false} onContinue={vi.fn()} onBack={vi.fn()} onClose={vi.fn()} onReset={vi.fn()} />
}

function GoalAmount() {
  const t = useTranslations()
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

describe.each(locales)('a wrong field says it below itself and takes the focus in $locale', ({ locale, messages }) => {
  it('Fresh start marks a wrong word on its field, keeps the text, and clears the error when the person types', async () => {
    mount(locale, messages, <FreshStart />)
    const field = screen.getByRole('textbox', { name: messages.profile.freshStart.confirmInstruction })
    expect(field).toHaveAttribute('enterkeyhint', 'done')
    fireEvent.change(field, { target: { value: 'orbti' } })
    act(() => { field.blur() })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData })) })
    expectFieldError(field, messages.profile.freshStart.confirmInstruction)
    expect(field).toHaveValue('orbti')
    fireEvent.change(field, { target: { value: 'orbt' } })
    expect(field).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('an empty name says it below the name field and takes the focus', async () => {
    holdAccount('user-1')
    mount(locale, messages, <EditNameScreen open onOpenChange={vi.fn()} />)
    const field = screen.getByRole('textbox', { name: messages.profile.editName.label })
    expect(field).toHaveAttribute('name', 'name')
    expect(field).toHaveAttribute('maxlength', '50')
    expect(field).toHaveAttribute('enterkeyhint', 'done')
    expect(field).toHaveAttribute('autocapitalize', 'words')
    act(() => { field.blur() })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.common.save })) })
    expectFieldError(field, messages.profile.editName.required)
  })

  it('an empty goal amount says it on the number and takes the focus', async () => {
    mount(locale, messages, <GoalAmount />)
    const field = screen.getByRole('textbox', { name: messages.goals.form.targetValueQuestion })
    expect(field).toHaveAttribute('enterkeyhint', 'next')
    expect(screen.getByRole('textbox', { name: messages.goals.form.unitQuestion })).toHaveAttribute('enterkeyhint', 'next')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.habits.flow.continue })) })
    expectFieldError(field, messages.goals.form.targetValueRequired)
    fireEvent.change(field, { target: { value: '12' } })
    expect(field).not.toHaveAttribute('aria-invalid')
  })

  it('an empty progress amount says it on the number and takes the focus', async () => {
    holdAccount('user-1')
    mount(locale, messages, <GoalProgressSentence goal={createMockGoal({ currentValue: 3, targetValue: 12 })} refetch={vi.fn()} onClose={vi.fn()} />)
    const field = screen.getByRole('textbox', { name: messages.goals.form.progressQuestion })
    expect(field).toHaveAttribute('enterkeyhint', 'done')
    expect(screen.getByRole('textbox', { name: messages.goals.progressNote })).toHaveAttribute('enterkeyhint', 'done')
    fireEvent.change(field, { target: { value: '' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.common.save })) })
    expectFieldError(field, messages.goals.form.progressValueInvalid)
  })
})
