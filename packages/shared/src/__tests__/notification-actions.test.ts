import { describe, expect, it } from 'vitest'
import {
  getNotificationDetailActionVisibility,
  getNotificationDestination,
  getNotificationInboxState,
  isRetiredNotification,
  getNotificationTargetKey,
  isViewableNotificationUrl,
  resolveNotificationUrl,
  shouldShowTodayAiSurface,
} from '../utils/notification-actions'
import { createMockNotification } from './factories'

describe('notification-actions', () => {
  it.each(['/social?tab=buddies', '/social', '/public-profile/123', '/u/thomas'])(
    'identifies %s as retired',
    (url) => {
      expect(isRetiredNotification({ url })).toBe(true)
      expect(isViewableNotificationUrl(url)).toBe(false)
    },
  )

  it.each([
    { url: '/streak', habitId: null },
    { url: '/chat', habitId: null },
    { url: '/calendar-sync?mode=review', habitId: null },
    { url: '/profile', habitId: null },
    { url: null, habitId: null },
    { url: null, habitId: 'habit-1' },
    { url: '/unknown', habitId: 'habit-1' },
  ])('keeps $url with $habitId and its destination', ({ url, habitId }) => {
    const notification = { url, habitId }
    expect(isRetiredNotification(notification)).toBe(false)
    expect(getNotificationTargetKey(url, habitId)).toBe(
      url === '/streak' ? 'nav.progress' : url === '/chat' ? 'nav.today'
        : url?.startsWith('/calendar-sync') ? 'nav.calendar' : url === '/profile' ? 'nav.profile' : null,
    )
  })

  it.each([undefined, '', 'https://orbit.app', '//evil.com'])(
    'does not classify a non-viewable URL %s as retired',
    (url) => { expect(isRetiredNotification({ url })).toBe(false) },
  )


  it.each([
    ['/', 'nav.today'],
    ['/calendar', 'nav.calendar'],
    ['/progress', 'nav.progress'],
    ['/progress?wrapped=month&year=2026&month=8', 'profile.wrappedTitle'],
    ['/profile', 'nav.profile'],
    ['/streak', 'nav.progress'],
    ['/goals?status=Active', 'nav.progress'],
    ['/chat', 'nav.today'],
    ['/calendar-sync?mode=review', 'nav.calendar'],
  ])('labels the existing target %s', (url, label) => {
    expect(getNotificationTargetKey(url)).toBe(label)
    expect(isViewableNotificationUrl(url)).toBe(true)
  })

  it('labels the scheduler reminder as a habit target', () => {
    const notification = createMockNotification({ url: '/', habitId: 'a12b34cd-1234-4567-89ab-123456789abc' })
    expect(getNotificationTargetKey(notification.url, notification.habitId)).toBe('notifications.habit')
    expect(getNotificationDetailActionVisibility(notification).canView).toBe(true)
    expect(getNotificationDestination(notification.url, notification.habitId)).toEqual({
      url: '/habits/a12b34cd-1234-4567-89ab-123456789abc', opensAi: false,
    })
  })

  it.each(['/unknown', '/social', '/habits/../login', '/habits/%2e%2e', '/habits/one/edit', '//evil.com', '/profile/unknown'])(
    'never offers a view to the unsupported destination %s', (url) => {
      expect(getNotificationTargetKey(url)).toBeNull()
      expect(getNotificationDestination(url, 'a12b34cd-1234-4567-89ab-123456789abc')).toBeNull()
      expect(getNotificationDetailActionVisibility({ url, isRead: false, habitId: null }).canView).toBe(false)
    },
  )

  it.each(['', '../profile', 'one?next=/profile', 'one#fragment', '%2e%2e'])('rejects a malformed habit target %s', (habitId) => {
    const notification = createMockNotification({ url: '/', habitId })
    expect(getNotificationDestination(notification.url, habitId)).toBeNull()
    expect(getNotificationTargetKey(notification.url, habitId)).toBeNull()
    expect(getNotificationDetailActionVisibility(notification).canView).toBe(false)
  })

  it('subtracts hidden unread rows once while retaining the endpoint total', () => {
    const retired = createMockNotification({ id: 'retired', url: '/social', isRead: false })
    const read = createMockNotification({ id: 'read', url: '/u/example', isRead: true })
    const pending = createMockNotification({ id: 'pending', url: '/streak', isRead: false })
    const active = createMockNotification({ id: 'active', url: '/unknown', isRead: false })
    expect(getNotificationInboxState([retired, read, pending, active], 20, ['retired', 'pending']))
      .toEqual({ visibleNotifications: [active], visibleUnreadCount: 18 })
    expect(getNotificationInboxState([retired], 0, []).visibleUnreadCount).toBe(0)
  })

  it('uses the endpoint total and subtracts only pending unread items', () => {
    const unread = createMockNotification({ id: 'unread', isRead: false })
    const read = createMockNotification({ id: 'read', isRead: true })
    expect(getNotificationInboxState([unread, read], 20, ['unread', 'read'])).toEqual({
      visibleNotifications: [], visibleUnreadCount: 19,
    })
    expect(getNotificationInboxState([], 20, []).visibleUnreadCount).toBe(20)
  })

  it('accepts safe internal URLs', () => {
    expect(isViewableNotificationUrl('/habits/1')).toBe(true)
    expect(isViewableNotificationUrl('/')).toBe(true)
  })

  it('rejects external or protocol-relative URLs', () => {
    expect(isViewableNotificationUrl('https://orbit.app')).toBe(false)
    expect(isViewableNotificationUrl('//evil.com')).toBe(false)
    expect(isViewableNotificationUrl(null)).toBe(false)
  })

  it('rejects destinations removed with the social feature', () => {
    expect(isViewableNotificationUrl('/social')).toBe(false)
    expect(isViewableNotificationUrl('/public-profile')).toBe(false)
    expect(isViewableNotificationUrl('/u/example')).toBe(false)
  })

  it.each([
    ['/progress', '/progress'],
    ['/progress?source=push#bank', '/progress?source=push#bank'],
    ['/progress/streak', '/progress/streak'],
    ['/progress/goals?status=Active', '/progress/goals?status=Active'],
    ['/progress/achievements?earned=latest', '/progress/achievements?earned=latest'],
    ['/streak?source=push#bank', '/progress/streak?source=push#bank'],
    ['/achievements?earned=latest', '/progress/achievements?earned=latest'],
    ['/insights?range=year', '/progress?range=year'],
    ['/goals/legacy-detail?status=Active#goal-1', '/progress/goals?status=Active#goal-1'],
    ['/retrospective/year', '/progress'],
  ])('resolves the progress route %s to its owning screen', (url, expected) => {
    expect(resolveNotificationUrl(url)).toBe(expected)
  })

  it('preserves current notification routes', () => {
    expect(resolveNotificationUrl('/habits/1?date=2026-08-28')).toBe(
      '/habits/1?date=2026-08-28',
    )
  })

  it('resolves legacy conversation and calendar links into the four destinations', () => {
    expect(resolveNotificationUrl('/chat')).toBe('/')
    expect(resolveNotificationUrl('/calendar-sync?mode=review')).toBe('/calendar?mode=review')
  })

  it('routes a closed-month notification to the Wrapped cover with its carried month', () => {
    expect(resolveNotificationUrl('/progress?wrapped=month&year=2026&month=8')).toBe(
      '/wrapped?period=month&year=2026&month=8',
    )
    expect(
      getNotificationDestination('/progress?wrapped=month&year=2026&month=8'),
    ).toEqual({
      url: '/wrapped?period=month&year=2026&month=8',
      opensAi: false,
    })
  })

  it('derives notification detail action visibility', () => {
    expect(
      getNotificationDetailActionVisibility({
        isRead: false,
        url: '/profile',
        habitId: null,
      }),
    ).toEqual({ canView: true, canMarkAsRead: true })

    expect(
      getNotificationDetailActionVisibility({
        isRead: true,
        url: null,
        habitId: null,
      }),
    ).toEqual({ canView: false, canMarkAsRead: false })
  })

  it('shows the line only on the unobstructed current day', () => {
    const visible = { isTodaySelected: true, inDrillOrSurface: false }
    expect(shouldShowTodayAiSurface(visible)).toBe(true)
    expect(shouldShowTodayAiSurface({ ...visible, isTodaySelected: false })).toBe(false)
    expect(shouldShowTodayAiSurface({ ...visible, inDrillOrSurface: true })).toBe(false)
  })
})
