import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { OnboardingComplete } from '@/components/onboarding/onboarding-complete'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

describe('OnboardingComplete', () => {
  it.each([true, false])('names the habit as on the list of today and has no line for Astra when signedOut=%s', (signedOut) => {
    render(<OnboardingComplete createdHabit="Read" remindersOff={false} skipped={false} signedOut={signedOut} dueToday general={false} onFinish={vi.fn()} />)
    expect(screen.getByText('title')).toBeVisible()
    expect(screen.getByText('body')).toBeVisible()
    expect(screen.queryByText('tellAstra')).not.toBeInTheDocument()
    expect(screen.queryByText('signedOutTitle')).not.toBeInTheDocument()
  })

  it('sends a signed-out person to sign in from the done screen', () => {
    const onFinish = vi.fn()
    render(<OnboardingComplete createdHabit="Exercise" remindersOff={false} skipped={false} signedOut dueToday general={false} onFinish={onFinish} />)
    fireEvent.click(screen.getByText('signIn'))
    expect(onFinish).toHaveBeenCalledOnce()
  })

  it('continues to the Pro step with one plain word when the Pro step follows', () => {
    const onFinish = vi.fn()
    render(<OnboardingComplete createdHabit="Read" remindersOff={false} skipped={false} signedOut={false} continuesToPro dueToday general={false} onFinish={onFinish} />)
    expect(screen.queryByText('seeDay')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('continue'))
    expect(onFinish).toHaveBeenCalledOnce()
  })

  it('sends a skipped signed-out run to sign in, and says so', () => {
    render(<OnboardingComplete createdHabit="" remindersOff={false} skipped signedOut dueToday general={false} onFinish={vi.fn()} />)
    expect(screen.getByText('skippedSignedOutTitle')).toBeInTheDocument()
    expect(screen.getByText('skippedSignedOutBody')).toBeInTheDocument()
    expect(screen.getByText('signIn')).toBeInTheDocument()
    expect(screen.queryByText('signedOutTitle')).not.toBeInTheDocument()
    expect(screen.queryByText('skippedTitle')).not.toBeInTheDocument()
    expect(screen.queryByText('skippedBody')).not.toBeInTheDocument()
  })

  it('sends a skipped signed-in run to the day, and says so', () => {
    render(<OnboardingComplete createdHabit="" remindersOff={false} skipped signedOut={false} dueToday general={false} onFinish={vi.fn()} />)
    expect(screen.getByText('skippedTitle')).toBeInTheDocument()
    expect(screen.getByText('skippedBody')).toBeInTheDocument()
    expect(screen.getByText('seeDay')).toBeInTheDocument()
  })

  it('never claims a habit is in the day when it is not due today', () => {
    render(<OnboardingComplete createdHabit="Walk" remindersOff={false} skipped={false} signedOut={false} dueToday={false} general={false} onFinish={vi.fn()} />)
    expect(screen.getByText('notTodayTitle')).toBeInTheDocument()
    expect(screen.getByText('notTodayBody')).toBeInTheDocument()
    expect(screen.queryByText('pending')).not.toBeInTheDocument()
  })

  it('names the reminders-off outcome for a habit that waits for another day', () => {
    render(<OnboardingComplete createdHabit="Walk" remindersOff skipped={false} signedOut={false} dueToday={false} general={false} onFinish={vi.fn()} />)
    expect(screen.getByText('notTodayRemindersOffBody')).toBeInTheDocument()
    expect(screen.queryByText('notTodayBody')).not.toBeInTheDocument()
  })

  it('never offers a reminder to a habit with no set days', () => {
    render(<OnboardingComplete createdHabit="Meditate" remindersOff skipped={false} signedOut={false} dueToday={false} general onFinish={vi.fn()} />)
    expect(screen.getByText('generalTitle')).toBeInTheDocument()
    expect(screen.getByText('generalBody')).toBeInTheDocument()
    expect(screen.queryByText('notTodayRemindersOffBody')).not.toBeInTheDocument()
    expect(screen.queryByText('remindersOffBody')).not.toBeInTheDocument()
  })

  it('reports the local draft first when a general habit is built signed out', () => {
    render(<OnboardingComplete createdHabit="Meditate" remindersOff skipped={false} signedOut dueToday={false} general onFinish={vi.fn()} />)
    expect(screen.getByText('signedOutTitle')).toBeInTheDocument()
    expect(screen.getByText('signedOutBody')).toBeInTheDocument()
    expect(screen.getByText('signIn')).toBeInTheDocument()
    expect(screen.queryByText('generalBody')).not.toBeInTheDocument()
  })

  it('names the no-reminders outcome without plan copy', () => {
    render(<OnboardingComplete createdHabit="Read" remindersOff skipped={false} signedOut={false} dueToday general={false} onFinish={vi.fn()} />)
    expect(screen.getByText('remindersOffBody')).toBeInTheDocument()
    expect(screen.queryByText(/Pro/u)).not.toBeInTheDocument()
  })
})
