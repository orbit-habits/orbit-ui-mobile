import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock('dompurify', () => ({
  default: { sanitize: (html: string) => html },
}))

vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({ data: { habitsById: new Map() }, isLoading: false, isError: false, refetch: vi.fn() }) }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { weekStartDay: 0 } }),
}))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

const mockMutateAsync = vi.fn().mockResolvedValue({})
const mockShowError = vi.fn()

vi.mock('@/hooks/use-goals', () => ({
  useCreateGoal: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
    error: null,
  }),
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({
    showError: mockShowError,
  }),
}))

vi.mock('@orbit/shared/utils/dates', () => ({
  formatAPIDate: () => '2025-06-15',
}))

import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import {
  holdAccount,
  recoverSameAccount,
  replaceAccountWith,
} from '@/__tests__/support/account-change'

describe('CreateGoalSheet', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    mockMutateAsync.mockClear()
    mockShowError.mockClear()
  })

  it('renders nothing when closed', () => {
    const { container } = render(
      <CreateGoalSheet open={false} onClose={vi.fn()} />,
    )
    expect(container.innerHTML).toBe('')
  })

  it('renders description field', () => {
    render(<CreateGoalSheet open={true} onClose={vi.fn()} />)
    expect(screen.getByLabelText(/goals.form.title/)).toBeInTheDocument()
  })

})

describe('CreateGoalSheet across an account change', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function describeAccountAGoal() {
    render(<CreateGoalSheet open onClose={vi.fn()} />)
    const field = screen.getByLabelText(/goals.form.title/)
    fireEvent.change(field, { target: { value: 'Run a half marathon' } })
    expect(field).toHaveValue('Run a half marathon')
  }

  it('drops the goal the previous account described when another replaces the tab', async () => {
    describeAccountAGoal()

    await replaceAccountWith('user-2')

    expect(screen.getByLabelText(/goals.form.title/)).toHaveValue('')
  })

  it('keeps the described goal when the same account recovers from a rejected refresh', async () => {
    describeAccountAGoal()

    await recoverSameAccount('user-1')

    expect(screen.getByLabelText(/goals.form.title/)).toHaveValue('Run a half marathon')
  })
})
