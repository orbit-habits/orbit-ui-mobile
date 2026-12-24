import { useAuthStore } from '@/stores/auth-store'
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'

import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

const mockUpdateName = vi.fn()

vi.mock('@/lib/actions/profile', () => ({
  updateName: (...args: unknown[]) => mockUpdateName(...args),
}))

const mockPatchProfile = vi.fn()
const mockInvalidate = vi.fn()
let mockProfileName = 'Alex'

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: { name: mockProfileName },
    patchProfile: mockPatchProfile,
    invalidate: mockInvalidate,
  }),
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

import { EditNameScreen } from '@/app/(app)/profile/_components/edit-name-screen'
import {
  holdAccount,
  recoverSameAccount,
  replaceAccountWith,
} from '@/__tests__/support/account-change'

function renderScreen(onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <EditNameScreen open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return onOpenChange
}

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('EditNameScreen', () => {
  beforeEach(() => {
    mockUpdateName.mockReset()
    mockPatchProfile.mockReset()
    mockInvalidate.mockReset()
    mockProfileName = 'Alex'
  })

  it('seeds the field with the current profile name', () => {
    renderScreen()

    expect(screen.getByDisplayValue('Alex')).toBeInTheDocument()
  })

  it('names the page by its sentence, with Save and Cancel on the desk and a back arrow in the top line', () => {
    renderScreen()
    expect(screen.getByRole('dialog', { name: 'profile.editName.title' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.back' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.save' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'profile.editName.label' })).toHaveValue('Alex')
  })

  it('cancels through the page without saving the draft', () => {
    const onOpenChange = renderScreen()
    fireEvent.change(screen.getByDisplayValue('Alex'), { target: { value: 'Draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByText('common.discardChangesTitle')).toBeInTheDocument()
    // WHY: the sheet double draws inline, outside the portal of the flow dialog, so the dialog hides it from the tree of roles. https://base-ui.com/react/components/dialog
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction', hidden: true }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(mockUpdateName).not.toHaveBeenCalled()
  })

  it('shows the required error and skips the action for a whitespace-only name', () => {
    renderScreen()

    fireEvent.change(screen.getByDisplayValue('Alex'), { target: { value: '   ' } })
    fireEvent.click(screen.getByText('common.save'))

    expect(screen.getByRole('alert')).toHaveTextContent('profile.editName.required')
    expect(mockUpdateName).not.toHaveBeenCalled()
  })

  it.each(['a'.repeat(51), 'a'.repeat(49) + '😀'])('shows the tooLong error and skips the action for %s', (name) => {
    renderScreen()

    fireEvent.change(screen.getByDisplayValue('Alex'), {
      target: { value: name },
    })
    fireEvent.click(screen.getByText('common.save'))

    expect(screen.getByRole('alert')).toHaveTextContent('profile.editName.tooLong')
    expect(mockUpdateName).not.toHaveBeenCalled()
  })

  it.each(['Ana Clara', 'a'.repeat(48) + '😀'])('saves a valid name trimmed, patches optimistically, and closes: %s', async (name) => {
    mockUpdateName.mockResolvedValue(undefined)
    const onOpenChange = renderScreen()

    fireEvent.change(screen.getByDisplayValue('Alex'), {
      target: { value: `  ${name}  ` },
    })
    fireEvent.click(screen.getByText('common.save'))

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(mockUpdateName).toHaveBeenCalledWith({ name }, 'account-a')
    expect(mockPatchProfile).toHaveBeenCalledWith({ name })
    expect(mockInvalidate).toHaveBeenCalled()
  })

  it('restores the previous name and shows an error when the server rejects', async () => {
    mockUpdateName.mockRejectedValue(new Error('boom'))
    const onOpenChange = renderScreen()

    fireEvent.change(screen.getByDisplayValue('Alex'), {
      target: { value: 'Ana Clara' },
    })
    fireEvent.click(screen.getByText('common.save'))

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(mockPatchProfile).toHaveBeenCalledWith({ name: 'Ana Clara' })
    expect(mockPatchProfile).toHaveBeenCalledWith({ name: 'Alex' })
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })
})

describe('EditNameScreen across an account change', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn())
    mockProfileName = 'Alex'
    holdAccount('user-1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function typeANewName() {
    renderScreen()
    fireEvent.change(screen.getByDisplayValue('Alex'), { target: { value: 'Ana Clara' } })
    expect(screen.getByDisplayValue('Ana Clara')).toBeInTheDocument()
  }

  it('drops the name typed by the previous account when another replaces the tab', async () => {
    typeANewName()
    mockProfileName = ''

    await replaceAccountWith('user-2')

    expect(screen.queryByDisplayValue('Ana Clara')).not.toBeInTheDocument()
  })

  it('keeps the typed name when the same account recovers from a rejected refresh', async () => {
    typeANewName()

    await recoverSameAccount('user-1')

    expect(screen.getByDisplayValue('Ana Clara')).toBeInTheDocument()
  })
})
