import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Checkbox } from '@/components/ui/checkbox'
import { CheckRow } from '@/components/ui/check-row'
import { Input } from '@/components/ui/input'
import { OtpInput } from '@/components/ui/otp-input'
import { Switch } from '@/components/ui/switch'
import { TimeField } from '@/components/ui/time-field'

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { uses24HourClock: true } }),
}))

vi.mock('next-intl', () => ({
  useLocale: () => 'en-US',
  useTranslations: () => (key: string) => key,
}))

describe('form primitives on web', () => {
  it.each([false, true])('focuses only on an explicit request, multiline=%s', (multiline) => {
    const shape = multiline ? { multiline: true as const, rows: 3 } : {}
    const props = { label: 'Email', value: 'invalid', onChange: vi.fn(), ...shape }
    const view = render(<><Input {...props} focusRequest={0} /><button>Continue</button></>)
    const input = screen.getByRole('textbox')
    const button = screen.getByRole('button')
    button.focus()
    view.rerender(<><Input {...props} error="Invalid email" focusRequest={1} /><button>Continue</button></>)
    expect(input).toHaveFocus()
    expect(input).toHaveAccessibleDescription('Invalid email')
    button.focus()
    view.rerender(<><Input {...props} value="editing" error="Still invalid" focusRequest={1} /><button>Continue</button></>)
    expect(button).toHaveFocus()
    view.rerender(<><Input {...props} error="Still invalid" focusRequest={2} /><button>Continue</button></>)
    expect(input).toHaveFocus()
  })

  it('gives email fields a form name and disables spellcheck without losing autocomplete', () => {
    render(<Input label="Email" value="" onChange={vi.fn()} kind="email" autoComplete="email" name="email" />)
    const input = screen.getByRole('textbox')
    expect(input).toHaveAttribute('name', 'email')
    expect(input).toHaveAttribute('autocomplete', 'email')
    expect(input).toHaveAttribute('spellcheck', 'false')
  })

  it('announces an error before its hint', () => {
    render(
      <Input
        label="Email"
        value="invalid"
        onChange={vi.fn()}
        error="Enter a valid email."
        hint="We reply to this address."
      />,
    )
    const input = screen.getByRole('textbox')
    const descriptionIds = input.getAttribute('aria-describedby')?.split(' ') ?? []

    expect(descriptionIds).toHaveLength(2)
    expect(document.getElementById(descriptionIds[0]!)).toHaveTextContent('Enter a valid email.')
    expect(document.getElementById(descriptionIds[1]!)).toHaveTextContent('We reply to this address.')
  })

  it('renders labelled single and multiline inputs with their shared limits', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <Input label="Habit name" value="Walk" onChange={onChange} maxLength={60} />,
    )
    const input = screen.getByRole('textbox', { name: 'Habit name' })
    expect(input).toHaveAttribute('maxlength', '60')
    fireEvent.change(input, { target: { value: 'Walk outside' } })
    expect(onChange).toHaveBeenCalledWith('Walk outside')

    rerender(
      <Input
        label="Description"
        value="One line"
        onChange={onChange}
        multiline
        rows={4}
        maxLength={120}
      />,
    )
    const textarea = screen.getByRole('textbox', { name: 'Description' })
    expect(textarea.tagName).toBe('TEXTAREA')
    expect(textarea).toHaveAttribute('rows', '4')
    expect(textarea).toHaveAttribute('maxlength', '120')
  })

  it('uses one real OTP input and derives all six painted cells from its value', () => {
    const onChange = vi.fn()
    const { container } = render(
      <OtpInput label="Verification code" value="12" onChange={onChange} error="Wrong code" />,
    )
    const input = screen.getByRole('textbox', { name: 'Verification code' })
    expect(container.querySelectorAll('input')).toHaveLength(1)
    expect(input).toHaveAttribute('inputmode', 'numeric')
    expect(input).toHaveAttribute('autocomplete', 'one-time-code')
    expect(input).not.toHaveAttribute('maxlength')
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(6)
    expect(screen.getAllByText('Wrong code')).toHaveLength(1)

    fireEvent.change(input, { target: { value: '123 456' } })
    expect(onChange).toHaveBeenCalledWith('123456')
  })

  it('keeps Checkbox interactive or paint only without using the accent for completion', () => {
    const onChange = vi.fn()
    const { container, rerender } = render(
      <Checkbox checked onChange={onChange} label="Done" />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Done' }))
    expect(onChange).toHaveBeenCalledWith(false)
    expect(container.querySelector('[data-slot="checkbox-box"]')).toHaveClass('bg-[var(--status-done)]')
    expect(container.querySelector('[data-slot="checkbox-box"]')).not.toHaveClass('bg-[var(--primary)]')
    expect(container.querySelector('[data-slot="checkbox-box"]')).toHaveClass('orbit-checkbox-box')
    expect(container.querySelector('[data-slot="checkbox-box"]')).toHaveAttribute('data-filled', '')
    rerender(<Checkbox checked={false} onChange={onChange} label="Done" />)
    expect(container.querySelector('[data-slot="checkbox-box"]')).not.toHaveAttribute('data-filled')
    expect(container.querySelector('[data-slot="checkbox-box"]')).toHaveClass('bg-transparent')

    rerender(<Checkbox checked={false} onChange={onChange} as="span" />)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('makes the full CheckRow the one control and replaces its description with an error', () => {
    const onChange = vi.fn()
    render(
      <CheckRow
        label="Drink water"
        checked={false}
        onChange={onChange}
        description="Before lunch"
        error="Choose a time"
        value={2}
      />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Drink water' }))
    expect(onChange).toHaveBeenCalledWith(true)
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.getByText('Choose a time')).toBeInTheDocument()
    expect(screen.queryByText('Before lunch')).not.toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('reports Switch state and passes the next state', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Switch label="Reminders" checked={false} onChange={onChange} />)
    const control = screen.getByRole('switch', { name: 'Reminders' })
    expect(control).toHaveAttribute('aria-checked', 'false')
    expect(control.querySelector('[data-slot="switch-track"]')).not.toHaveAttribute('data-checked')
    rerender(<Switch label="Reminders" checked onChange={onChange} />)
    expect(control.querySelector('[data-slot="switch-track"]')).toHaveAttribute('data-checked')
    rerender(<Switch label="Reminders" checked={false} onChange={onChange} />)
    fireEvent.click(control)
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('keeps the digits of a numeric keypad as typed and saves the hour once it is complete', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TimeField label="Exact time" value="" onChange={onChange} hourCycle="h23" />)
    const input = screen.getByLabelText('Exact time')

    expect(input).toHaveAttribute('inputmode', 'numeric')
    await user.type(input, '1')
    expect(input).toHaveValue('1')
    expect(onChange).not.toHaveBeenCalled()
    await user.type(input, '9')
    expect(input).toHaveValue('19')
    expect(onChange).not.toHaveBeenCalled()
    await user.type(input, '3')
    expect(input).toHaveValue('193')
    expect(onChange).not.toHaveBeenCalled()
    await user.type(input, '0')
    expect(input).toHaveValue('1930')
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith('19:30')

    await user.keyboard('{Backspace}{Backspace}')
    expect(input).toHaveValue('19')
    await user.tab()
    expect(onChange).toHaveBeenLastCalledWith('19:00')
  })

  it('accepts typed and pasted h23 separators without emitting invalid values', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TimeField label="Exact time" value="" onChange={onChange} hourCycle="h23" />)
    const input = screen.getByLabelText('Exact time')

    await user.type(input, '19')
    await user.type(input, ':')
    expect(input).toHaveValue('19:')
    await user.type(input, '30')
    expect(onChange).toHaveBeenLastCalledWith('19:30')

    await user.clear(input)
    await user.paste('0745')
    expect(input).toHaveValue('0745')
    expect(onChange).toHaveBeenLastCalledWith('07:45')

    await user.clear(input)
    await user.paste('07:45')
    expect(input).toHaveValue('07:45')
    expect(onChange).toHaveBeenLastCalledWith('07:45')

    onChange.mockClear()
    await user.clear(input)
    await user.type(input, '2930')
    expect(input).toHaveValue('2930')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps the h12 presentation and 24 hour wire conversion', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = render(
      <TimeField label="Exact time" value="19:30" onChange={onChange} hourCycle="h12" />,
    )
    const input = screen.getByLabelText('Exact time')
    expect(input).toHaveAttribute('type', 'text')
    expect(input).toHaveAttribute('inputmode', 'text')
    expect(input).toHaveAttribute('data-hour-cycle', 'h12')
    expect(input).toHaveValue('7:30 pm')
    await user.clear(input)
    await user.type(input, '7:45 am')
    expect(onChange).toHaveBeenCalledWith('07:45')

    fireEvent.blur(input)
    rerender(<TimeField label="Exact time" value="19:30" onChange={onChange} />)
    expect(screen.getByLabelText('Exact time')).toHaveAttribute('data-hour-cycle', 'h23')
    expect(screen.getByLabelText('Exact time')).toHaveValue('19:30')
  })
})
