import { useEffect } from 'react'
import { act, create } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checklistTemplateKeys } from '@orbit/shared/query'
import { useCreateChecklistTemplate, useDeleteChecklistTemplate } from '@/hooks/use-checklist-templates'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAuthStore } from '@/stores/auth-store'

beforeEach(async () => {
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
})
afterEach(async () => {
  await clearAllTokens()
  useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, expiresAt: null })
  vi.unstubAllGlobals()
})

it.each(['create', 'delete'] as const)('a late %s error of the previous account leaves the templates of the next account', async (kind) => {
  const answers: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { answers.push(resolve) }))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const templates = () => queryClient.getQueryData(checklistTemplateKeys.lists())
  queryClient.setQueryData(checklistTemplateKeys.lists(), [{ id: 'old', name: 'Old', items: [] }])
  const mutation = { run: () => {} }
  function Harness() {
    const add = useCreateChecklistTemplate()
    const remove = useDeleteChecklistTemplate()
    useEffect(() => { mutation.run = () => { if (kind === 'create') add.mutate({ name: 'New', items: [] }); else remove.mutate('old') } })
    return null
  }
  let tree!: ReturnType<typeof create>
  await act(() => { tree = create(<QueryClientProvider client={queryClient}><Harness /></QueryClientProvider>) })
  await act(() => { mutation.run() })
  await vi.waitFor(() => expect(answers).toHaveLength(1))

  advanceAccountGeneration()
  const next = [{ id: 'next', name: 'Next', items: [] }]
  queryClient.setQueryData(checklistTemplateKeys.lists(), next)
  await act(() => { answers[0]!(Response.json({ error: 'Failed' }, { status: 500 })) })
  await vi.waitFor(() => expect(queryClient.isMutating()).toBe(0))

  expect(templates()).toEqual(next)
  await act(() => { tree.unmount() })
})
