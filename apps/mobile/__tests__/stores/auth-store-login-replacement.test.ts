import { fetchMock, holdAsyncStorageRemove, holdSecureStoreWrite, installAuthSessionHarness, posthogSdk, secureStoreEntries, widgetState } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { captureException } from '@sentry/react-native'
import * as SecureStore from 'expo-secure-store'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { notificationKeys, profileKeys } from '@orbit/shared/query'
import { getStepUpStorageKey } from '@orbit/shared/utils'
import StepUpScreen from '@/app/step-up'
import { getAccountId } from '@/lib/account-scope'
import { hasPendingGoogleAuthSession, markPendingGoogleAuthSession } from '@/lib/google-auth-callback'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { queryClient } from '@/lib/query-client'
import { getRefreshToken, getToken, setRefreshToken, setToken } from '@/lib/secure-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import { beginStepUpChallenge } from '@/lib/step-up-storage'
import { readStoredSupportDraft, writeStoredSupportDraft } from '@/lib/support-draft-storage'
import { getSessionGeneration, useAuthStore } from '@/stores/auth-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const TestRenderer = require('react-test-renderer')

vi.unmock('@/lib/sentry')

installAuthSessionHarness()

describe('mobile auth store login replacement paths', () => {
  it('refuses credentials from a callback owned by a replaced session', async () => {
    const oldEpoch = getSessionGeneration().epoch
    const replacement = { userId: 'replacement', email: 'new@example.com', name: 'New' }
    await useAuthStore.getState().login('replacement-token', null, replacement)
    vi.mocked(SecureStore.setItemAsync).mockClear()

    const result = await useAuthStore.getState().login('old-google-token', 'old-refresh', {
      userId: 'old-google', email: 'old@example.com', name: 'Old',
    }, oldEpoch)

    expect(result).toBeNull()
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled()
    expect(await getToken()).toBe('replacement-token')
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState().user?.userId).toBe(replacement.userId)
  })

  it('does not carry a draft into a sign-in that replaces another account', async () => {
    await useAuthStore.getState().login('account-a-token', null, { userId: 'account-a', email: 'a@example.test', name: 'Account A' })
    useOnboardingDraftStore.getState().bufferHabit({ title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(useOnboardingDraftStore.getState().habits).toHaveLength(1)

    await useAuthStore.getState().login('account-b-token', null, { userId: 'account-b', email: 'b@example.test', name: 'Account B' })

    expect(getAccountId()).toBe('account-b')
    expect(useOnboardingDraftStore.getState().accountKey).toBe('account-b')
    expect(useOnboardingDraftStore.getState().habits).toEqual([])
    expect(useAuthStore.getState().user?.userId).toBe('account-b')
  })

  it('signs out without a revocation request when no refresh token is stored', async () => {
    await setToken('access-token')
    useAuthStore.setState({
      isAuthenticated: true, sessionPhase: 'signed-in',
      user: { userId: 'user-1', email: 'user@example.test', name: 'User' }, isLoading: false,
    })

    await useAuthStore.getState().logout()

    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith(API.auth.logout))).toBe(false)
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, sessionPhase: 'signed-out' })
  })

  it('clears any stale refresh token during login when no new refresh token is provided', async () => {
    await setRefreshToken('stale-refresh-token')
    await useAuthStore.getState().login('access-token', null, { userId: 'user-1', email: 'user@example.com', name: 'User' })

    expect(await getToken()).toBe('access-token')
    expect(await getRefreshToken()).toBeNull()
    expect(widgetState.token).toBe('access-token')
    expect(posthogSdk.reset).not.toHaveBeenCalled()
    expect(posthogSdk.identify).toHaveBeenCalledExactlyOnceWith('user-1')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('clears a mounted step up code when another account logs in', async () => {
    const userOne = { userId: 'user-1', email: 'user@example.com', name: 'User' }
    const userTwo = { userId: 'user-2', email: 'next@example.com', name: 'Next' }
    await useAuthStore.getState().login('first-token', null, userOne)
    await beginStepUpChallenge('delete', userOne.userId)
    await beginStepUpChallenge('delete', userTwo.userId)
    expect(useAuthStore.getState().user?.userId).toBe('user-1')
    expect(await AsyncStorage.getItem(getStepUpStorageKey('delete', userOne.userId))).not.toBeNull()

    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(StepUpScreen)))
      await Promise.resolve()
    })
    const codeInput = () => tree.root.findAll((node: { props: Record<string, unknown> }) =>
      node.props.accessibilityLabel === 'stepUp.codeLabel' && typeof node.props.onChangeText === 'function',
    )[0]
    const confirmButton = () => tree.root.findAll((node: { props: Record<string, unknown> }) => /^button-(primary|destructive)-sm$/.test(String(node.props.testID)))[0]
    expect(codeInput()).toBeDefined()
    TestRenderer.act(() => { codeInput().props.onChangeText('123456') })
    expect(codeInput().props.value).toBe('123456')
    expect(confirmButton().props.disabled).toBe(false)

    const tokenWrite = holdSecureStoreWrite('auth_token')
    const cacheClear = holdAsyncStorageRemove('@orbit/query-cache')
    const accountGeneration = getAccountGeneration()
    let replacementLogin!: Promise<(() => boolean) | null>
    await TestRenderer.act(async () => {
      replacementLogin = useAuthStore.getState().login('second-token', null, userTwo)
      await tokenWrite.entered
    })
    expect(useAuthStore.getState().sessionPhase).toBe('establishing')
    expect(tree.toJSON()).toBeNull()
    expect(getAccountGeneration()).toBe(accountGeneration)

    await TestRenderer.act(async () => { tokenWrite.release(); await cacheClear.entered })
    expect(useAuthStore.getState().user?.userId).toBe('user-2')
    expect(getAccountGeneration()).toBe(accountGeneration)
    expect(tree.toJSON()).toBeNull()

    await TestRenderer.act(async () => { cacheClear.release(); await replacementLogin })
    expect(codeInput().props.value).toBe('')
    TestRenderer.act(() => { confirmButton().props.onPress?.() })
    expect(codeInput().props.value, 'Confirm on an empty code asks for the code and keeps the field empty').toBe('')
    TestRenderer.act(() => tree.unmount())
  })

  it('deletes the pending OAuth attempt when another account signs in', async () => {
    await markPendingGoogleAuthSession('attempt-1', 'verifier', 'state')
    expect(hasPendingGoogleAuthSession()).toBe(true)

    await useAuthStore.getState().login('replacement-token', null, { userId: 'replacement-user', email: 'replacement@example.com', name: 'Replacement' })

    expect(hasPendingGoogleAuthSession()).toBe(false)
    expect(await SecureStore.getItemAsync('google_auth_attempt')).toBeNull()
  })

  it('revokes a completed login owner when a replacement login publishes', async () => {
    const firstOwner = await useAuthStore.getState().login('first-token', 'first-refresh', { userId: 'first-user', email: 'first@example.com', name: 'First' })
    expect(firstOwner?.()).toBe(true)

    const replacementOwner = await useAuthStore.getState().login('new-token', 'new-refresh', { userId: 'new-user', email: 'new@example.com', name: 'New' })

    expect(firstOwner?.()).toBe(false)
    expect(replacementOwner?.()).toBe(true)
    expect(useAuthStore.getState().user?.userId).toBe('new-user')
  })

  it('persists the new tokens before clearing cached query data on login', async () => {
    const staleNotifications = { items: [], unreadCount: 2 }
    queryClient.setQueryData(notificationKeys.list({}), staleNotifications)
    const cacheSnapshots = new Map<string, unknown>()
    vi.mocked(SecureStore.setItemAsync).mockImplementation((key, value) => {
      secureStoreEntries.set(key, value)
      cacheSnapshots.set(key, queryClient.getQueryData(notificationKeys.list({})))
      return Promise.resolve()
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', { userId: 'user-1', email: 'user@example.com', name: 'User' })

    expect(cacheSnapshots.get('auth_token')).toEqual(staleNotifications)
    expect(cacheSnapshots.get('refresh_token')).toEqual(staleNotifications)
    expect(queryClient.getQueryData(notificationKeys.list({}))).toBeUndefined()
  })

  it('does not carry the support draft into a replacement account', async () => {
    await writeStoredSupportDraft(JSON.stringify({ subject: 'Billing', message: 'Previous account draft' }))
    expect(await readStoredSupportDraft()).not.toBeNull()

    await useAuthStore.getState().login('access-token', 'refresh-token', { userId: 'user-1', email: 'user@example.com', name: 'User' })

    expect(await readStoredSupportDraft()).toBeNull()
  })

  it('keeps the protected tree unavailable until account cleanup completes', async () => {
    queryClient.setQueryData(notificationKeys.list({}), { items: [], unreadCount: 1 })
    const cacheClear = holdAsyncStorageRemove('@orbit/query-cache')
    let protectedTreeMounts = 0
    const cachedEmailsAtPublish: (string | undefined)[] = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (!state.isAuthenticated) return
      protectedTreeMounts += 1
      cachedEmailsAtPublish.push(queryClient.getQueryData<{ email: string }>(profileKeys.detail())?.email)
    })

    const login = useAuthStore.getState().login('access-token', 'refresh-token', { userId: 'user-1', email: 'user@example.com', name: 'User' })
    await cacheClear.entered
    try {
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false })
      expect(protectedTreeMounts).toBe(0)
    } finally {
      cacheClear.release()
      await login
      unsubscribe()
    }

    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true })
    expect(protectedTreeMounts).toBe(1)
    expect(cachedEmailsAtPublish).toEqual(['user@example.com'])
    expect(queryClient.getQueryData(notificationKeys.list({}))).toBeUndefined()
  })

  it('reports a failed logout request and still ends the session', async () => {
    vi.mocked(captureException).mockClear()
    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1', email: 'user@example.test', name: 'User',
    })
    const failure = new TypeError('Network request failed')
    fetchMock.mockImplementation((input: string | URL | Request) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      return url.endsWith(API.auth.logout) ? Promise.reject(failure) : Promise.resolve(new Response(null, { status: 204 }))
    })

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)

    expect(captureException).toHaveBeenCalledWith(failure)
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, sessionPhase: 'signed-out' })
  })

  it('reports widget bridge and teardown failures without failing the primary transition', async () => {
    vi.mocked(captureException).mockClear()
    const saveFailure = new Error('widget save failed')
    const clearFailure = new Error('widget clear failed')
    __setOrbitWidgetModuleForTests({
      saveToken: () => Promise.reject(saveFailure),
      clearToken: () => Promise.reject(clearFailure),
      syncTheme: () => Promise.resolve(),
      syncWidgetData: () => Promise.resolve(),
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1', email: 'user@example.test', name: 'User',
    })
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(captureException).toHaveBeenCalledWith(saveFailure)

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(captureException).toHaveBeenCalledWith(clearFailure)

    const loginFailure = new Error('token write failed')
    const teardownFailure = new Error('token delete failed')
    vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(loginFailure)
    vi.mocked(SecureStore.deleteItemAsync).mockImplementation((key) =>
      (key === 'auth_token' ? Promise.reject(teardownFailure) : Promise.resolve()))
    await expect(useAuthStore.getState().login('access-token', null, {
      userId: 'user-1', email: 'user@example.test', name: 'User',
    })).rejects.toThrow('token write failed')
    expect(captureException).toHaveBeenCalledWith(teardownFailure)
  })
})
