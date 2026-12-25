import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ReminderSection } from '@/components/habits/habit-form-fields/reminder-section'
import { buildCreateHabitRequest, buildEmptyHabitFormValues } from '@orbit/shared/utils'

vi.mock('@/hooks/use-push-subscriptions', () => ({
  usePushSubscriptions: () => ({ count: 0, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false }),
}))

vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    options,
    onChange,
    label,
  }: {
    value: string
    options: ReadonlyArray<{ value: string; label: string }>
    onChange: (value: string) => void
    label?: string
  }) => (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
const translate = (key: string, params?: Record<string, unknown>) =>
  params && key !== 'habits.form.relativeReminderMax' ? `${key}(${JSON.stringify(params)})` : key
const t = translate as unknown as Parameters<typeof ReminderSection>[0]['t']

type Props = Parameters<typeof ReminderSection>[0]

function renderSection(overrides?: Partial<Props>) {
  const props: Props = {
    reminderEnabled: true,
    reminderTimes: [15, 30],
    onReminderTimesChange: vi.fn(),
    reminderLabel: (minutes: number) => `label-${minutes}`,
    t,
    ...overrides,
  }
  render(<ReminderSection {...props} />)
  return props
}

describe('ReminderSection', () => {
  it('adds an after-due choice to the relative request', () => {
    const props = renderSection({ reminderTimes: [15] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminder15minAfter'))
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([15, -15])
    const form = { ...buildEmptyHabitFormValues('2025-03-10'), dueTime: '09:00', reminderEnabled: true }
    const request = buildCreateHabitRequest(form, [15, -15], [], [], [])
    expect(request.relativeReminders).toEqual([{ minutesBefore: 15 }, { minutesBefore: -15 }])
  })

  it('collapses the body when reminders are disabled', () => {
    renderSection({ reminderEnabled: false })
    expect(screen.queryByRole('button', { name: 'habits.form.reminderAdd' })).toBeNull()
    expect(screen.queryByText('label-15')).toBeNull()
  })

  it('renders a chip per reminder time using the label formatter', () => {
    renderSection({ reminderTimes: [15, 30] })
    expect(screen.getByText('label-15')).toBeInTheDocument()
    expect(screen.getByText('label-30')).toBeInTheDocument()
  })

  it('removes the clicked reminder and keeps the rest', () => {
    const props = renderSection({ reminderTimes: [15, 30] })
    fireEvent.click(screen.getAllByLabelText('habits.form.removeReminder')[0]!)
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([30])
  })

  it('disables removal when only one reminder remains', () => {
    renderSection({ reminderTimes: [15] })
    expect(screen.getByLabelText('habits.form.removeReminder')).toBeDisabled()
    expect(screen.getByText('habits.form.reminderLastRequired')).toBeDefined()
  })

  it('adds a preset reminder sorted descending and hides already-selected presets', () => {
    const props = renderSection({ reminderTimes: [10] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    expect(screen.queryByText('habits.form.reminder10min')).toBeNull()
    fireEvent.click(screen.getByText('habits.form.reminder1hour'))
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([60, 10])
  })

  it('adds a custom reminder in minutes', () => {
    const props = renderSection({ reminderTimes: [] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' }), {
      target: { value: '45' },
    })
    fireEvent.click(screen.getByLabelText('common.add'))
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([45])
  })

  it('multiplies custom hours and days into minutes', () => {
    const props = renderSection({ reminderTimes: [] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    fireEvent.change(screen.getByLabelText('habits.form.reminderCustomUnit'), {
      target: { value: 'days' },
    })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' }), {
      target: { value: '2' },
    })
    fireEvent.click(screen.getByLabelText('common.add'))
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([2880])
  })

  it('ignores a non-positive custom value', () => {
    const props = renderSection({ reminderTimes: [] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' }), {
      target: { value: '0' },
    })
    fireEvent.click(screen.getByLabelText('common.add'))
    expect(props.onReminderTimesChange).not.toHaveBeenCalled()
  })

  it('submits a custom reminder on Enter', () => {
    const props = renderSection({ reminderTimes: [] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    const input = screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' })
    fireEvent.change(input, { target: { value: '3' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([3])
  })

  it('does not add a duplicate custom reminder', () => {
    const props = renderSection({ reminderTimes: [60] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' }), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('habits.form.reminderCustomUnit'), {
      target: { value: 'hours' },
    })
    fireEvent.click(screen.getByLabelText('common.add'))
    expect(props.onReminderTimesChange).not.toHaveBeenCalled()
  })

  it('saves a custom after-due reminder as a signed offset', () => {
    const props = renderSection({ reminderTimes: [15] })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    fireEvent.change(screen.getByLabelText('habits.form.reminderDirection'), {
      target: { value: 'after' },
    })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' }), {
      target: { value: '30' },
    })
    fireEvent.click(screen.getByLabelText('common.add'))
    expect(props.onReminderTimesChange).toHaveBeenCalledWith([15, -30])
  })

  it('rejects an after-due offset beyond the allowed range', () => {
    const props = renderSection({ reminderTimes: [15], onValidationError: vi.fn() })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.reminderAdd' }))
    fireEvent.click(screen.getByText('habits.form.reminderCustom'))
    fireEvent.change(screen.getByLabelText('habits.form.reminderDirection'), {
      target: { value: 'after' },
    })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.reminderCustomLabel' }), {
      target: { value: '1440' },
    })
    fireEvent.click(screen.getByLabelText('common.add'))
    expect(props.onValidationError).toHaveBeenCalledWith('habits.form.invalidRelativeReminder')
    expect(props.onReminderTimesChange).not.toHaveBeenCalled()
  })

  it('shows the shared limit instead of offering a preset when full', () => {
    const props = renderSection({
      reminderTimes: Array.from({ length: 14 }, (_, index) => index + 1),
      scheduledReminderCount: 1,
      onValidationError: vi.fn(),
    })
    expect(screen.getByText('habits.form.relativeReminderMax')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'habits.form.reminderAdd' })).toBeNull()
    expect(props.onReminderTimesChange).not.toHaveBeenCalled()
  })

  it('shows the shared limit instead of offering a custom offset when full', () => {
    const props = renderSection({
      reminderTimes: [15],
      scheduledReminderCount: 14,
      onValidationError: vi.fn(),
    })
    expect(screen.getByText('habits.form.relativeReminderMax')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'habits.form.reminderAdd' })).toBeNull()
    expect(props.onReminderTimesChange).not.toHaveBeenCalled()
  })
})

it.each(['en', 'pt-BR'])('renders the reminder cap in %s', async (locale) => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const en = (await import('@orbit/shared/i18n/en.json')).default
  const ptBR = (await import('@orbit/shared/i18n/pt-BR.json')).default
  const realTranslate = createTranslator({ locale, messages: locale === 'en' ? en : ptBR })
  renderSection({ reminderTimes: Array.from({ length: 15 }, (_, index) => index), t: realTranslate })
  expect(screen.getByText(locale === 'en' ? 'Maximum 15 reminders' : 'No máximo 15 lembretes')).toBeInTheDocument()
})
