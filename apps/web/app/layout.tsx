import type { Metadata, Viewport } from 'next'
import { cookies, headers } from 'next/headers'
import { Suspense, type CSSProperties } from 'react'
import { geist, geistMono, spaceGrotesk } from './fonts'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale, getMessages, getTranslations } from 'next-intl/server'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { neutralColors, skeletonBeat, skeletonPulseIterations } from '@orbit/shared/theme'
import { getAccountDay } from '@orbit/shared/utils'
import { captureException } from '@sentry/nextjs'
import { PwaLaunchHandler } from '@/components/pwa-launch-handler'
import { PostHogProvider } from '@/components/posthog-provider'
import { NavigationHistoryTracker } from '@/components/navigation/navigation-history-tracker'
import { RouteContext } from '@/components/navigation/route-context'
import { resolveInitialTheme, resolveWebPaperCss, resolveWebThemeVariables } from '@/lib/theme-dom'
import { buildThemeBootstrapScript } from '@/lib/theme-bootstrap'
import { EARLY_PRESS_SCRIPT } from '@/lib/early-press'
import { FIRST_PAGE_END_ID, holdsPaintForWholePage } from '@/lib/first-page-paint'
import { readRenderProfile } from '@/lib/server-profile'
import { ThrottleScreen } from '@/components/ui/throttle-screen'
import { DesktopWindowBar } from '@/components/desktop-window-bar'
import { ACCOUNT_ID_HEADER, AUTH_COOKIE, REFRESH_COOKIE } from '@/lib/auth-api'
import { TIME_ZONE_COOKIE } from '@/lib/client-cookie'
import { PublicSessionBootstrap } from '@/lib/public-session-bootstrap'
import { SessionCookieProvider } from '@/lib/session-cookie-provider'
import { SidebarPreferenceProvider } from '@/components/shell/sidebar-preference-provider'
import { SIDEBAR_COLLAPSED_COOKIE, parseSidebarCollapsed } from '@/lib/sidebar-preference'
import { InputWatcher } from '@/components/shell/input-watcher'
import { KeyboardPlatformProvider } from '@/components/shell/keyboard-platform-provider'
import { AccountClock } from '@/lib/account-clock'
import { AccountPreload, type PreloadedAccount, type PreloadedProfile, type PreloadedQuery } from '@/lib/account-preload'
import { NotificationsPreload } from '@/lib/notifications-preload'
import { loadInitialNotifications } from '@/lib/server-notifications'
import { RENDER_DATE_HEADER, RENDER_PATHNAME_HEADER } from '@/lib/server-preload-headers'
import { readRenderTodayInitialHabits, type TodayInitialHabits } from './(app)/today-initial-data'
import './globals.css'

function buildPreloadedAccount(
  accountId: string | null,
  preloadedProfile: PreloadedProfile | null,
  todayHabits: TodayInitialHabits | null,
): PreloadedAccount {
  const queries: PreloadedQuery[] = []
  if (preloadedProfile) {
    queries.push({ queryKey: profileKeys.detail(), data: preloadedProfile.profile, updatedAt: preloadedProfile.updatedAt })
  }
  if (todayHabits) {
    const updatedAt = todayHabits.updatedAt ?? Date.now()
    const [, , rawFilters] = todayHabits.queryKey
    const { completeDay: _completeDay, ...countFilters } = rawFilters
    queries.push(
      { queryKey: todayHabits.queryKey, data: todayHabits.items, updatedAt },
      { queryKey: habitKeys.listTotalCount(countFilters), data: todayHabits.totalCount, updatedAt },
    )
  }
  return { accountId, profile: preloadedProfile, queries }
}

function startSavedDayHabits(
  pathname: string | null,
  requestedDate: string | undefined,
  savedTimeZone: string | undefined,
) {
  if (pathname !== '/' || !savedTimeZone) return { savedDay: null, pending: null }
  const savedDay = getAccountDay(new Date(), savedTimeZone)
  return { savedDay, pending: readRenderTodayInitialHabits(requestedDate, savedDay) }
}

async function resolveLayoutTodayHabits(
  pathname: string | null,
  requestedDate: string | undefined,
  timeZone: string | null,
  saved: ReturnType<typeof startSavedDayHabits>,
): Promise<TodayInitialHabits | null> {
  if (pathname !== '/') return null
  const initialToday = getAccountDay(new Date(), timeZone)
  return saved.savedDay === initialToday
    ? await saved.pending
    : await readRenderTodayInitialHabits(requestedDate, initialToday)
}

async function loadInitialAccount(options: {
  hasSessionCookie: boolean
  cookieTheme: string | undefined
  accountId: string | null
  pathname: string | null
  requestedDate: string | undefined
  savedTimeZone: string | undefined
}) {
  const { hasSessionCookie, cookieTheme, accountId, pathname, requestedDate, savedTimeZone } = options
  if (hasSessionCookie) {
    const saved = startSavedDayHabits(pathname, requestedDate, savedTimeZone)
    try {
      const profile = await readRenderProfile()
      const now = Date.now()
      const timeZone = profile?.timeZone ?? null
      const todayHabits = await resolveLayoutTodayHabits(pathname, requestedDate, timeZone, saved)
      // WHY: Only Today gives the server profile to the cache. On another route a profile known at the first render opens the calendar prompt before a page that loads its code later, as the create form, registers its overlay: https://github.com/orbit-habits/orbit-tickets/issues/3156
      const preloadedProfile = profile && pathname === '/' ? { profile, updatedAt: now } : null
      const preloadedAccount = preloadedProfile || todayHabits
        ? buildPreloadedAccount(accountId, preloadedProfile, todayHabits)
        : null
      return {
        theme: resolveInitialTheme(cookieTheme, profile?.themePreference),
        timeZone,
        now,
        preloadedAccount,
      }
    } catch (error) {
      // WHY: Public routes must still render when the profile API or session is unavailable; https://github.com/orbit-habits/orbit-tickets/issues/1311.
      void saved.pending?.catch(() => null)
      captureException(error)
    }
  }
  return { theme: resolveInitialTheme(cookieTheme), timeZone: null, now: Date.now(), preloadedAccount: null }
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta')
  const title = t('title')
  const description = t('description')
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://app.useorbit.org'),
    description,
    icons: {
      icon: [
        { url: '/favicon.ico', type: 'image/x-icon' },
        { url: '/favicon-16.png', type: 'image/png', sizes: '16x16' },
        { url: '/favicon-32.png', type: 'image/png', sizes: '32x32' },
      ],
      apple: [{ url: '/apple-icon.png', type: 'image/png', sizes: '180x180' }],
    },
    openGraph: {
      title,
      description,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: neutralColors.light.bg },
    { media: '(prefers-color-scheme: dark)', color: neutralColors.dark.bg },
  ],
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale()
  const messages = await getMessages()
  const requestHeaders = await headers()
  const nonce = requestHeaders.get('x-nonce') ?? undefined
  const platform = requestHeaders.get('sec-ch-ua-platform') || requestHeaders.get('user-agent') || ''
  const applePlatform = /Mac|iPhone|iPad|iPod|iOS/i.test(platform)
  const cookieStore = await cookies()
  const hasSessionCookie = Boolean(cookieStore.get(AUTH_COOKIE)?.value || cookieStore.get(REFRESH_COOKIE)?.value)
  const [initialAccount, initialNotifications] = await Promise.all([
    loadInitialAccount({
      hasSessionCookie,
      cookieTheme: cookieStore.get('orbit_theme_mode')?.value,
      accountId: requestHeaders.get(ACCOUNT_ID_HEADER),
      pathname: requestHeaders.get(RENDER_PATHNAME_HEADER),
      requestedDate: requestHeaders.get(RENDER_DATE_HEADER) ?? undefined,
      savedTimeZone: cookieStore.get(TIME_ZONE_COOKIE)?.value,
    }),
    loadInitialNotifications(hasSessionCookie),
  ])
  const initialTheme = initialAccount.theme ?? 'dark'
  const initialNow = initialAccount.now
  const initialThemeStyle = {
    ...resolveWebThemeVariables('orange', initialTheme),
    colorScheme: initialTheme,
    '--skeleton-beat': `${skeletonBeat}ms`,
    '--skeleton-pulse-iterations': skeletonPulseIterations,
  } as CSSProperties
  const themeBootstrapScript = buildThemeBootstrapScript(initialAccount.theme)

  return (
    <html
      lang={locale}
      className={`${initialTheme} scheme-orange ${geist.variable} ${spaceGrotesk.variable} ${geistMono.variable}`}
      style={initialThemeStyle}
      suppressHydrationWarning
    >
      <head>
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
        <style nonce={nonce} dangerouslySetInnerHTML={{ __html: resolveWebPaperCss() }} />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: themeBootstrapScript,
          }}
        />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: EARLY_PRESS_SCRIPT }} />
        {holdsPaintForWholePage(requestHeaders.get(RENDER_PATHNAME_HEADER)) ? <link rel="expect" href={`#${FIRST_PAGE_END_ID}`} blocking="render" /> : null}
      </head>
      <body className="bg-[var(--bg)] text-[var(--fg-1)] font-sans antialiased">
        <PostHogProvider>
          <NextIntlClientProvider locale={locale} messages={messages}>
            <RouteContext>
              <PwaLaunchHandler />
              <InputWatcher />
              <Suspense fallback={null}>
                <PublicSessionBootstrap hasSessionCookie={hasSessionCookie} />
                <NavigationHistoryTracker />
              </Suspense>
              <SessionCookieProvider hasSessionCookie={hasSessionCookie}>
                <KeyboardPlatformProvider applePlatform={applePlatform}>
                  <SidebarPreferenceProvider initialCollapsed={parseSidebarCollapsed(cookieStore.get(SIDEBAR_COLLAPSED_COOKIE)?.value)}>
                    <NotificationsPreload initialNotifications={initialNotifications}>
                      <AccountPreload initialAccount={initialAccount.preloadedAccount}>
                        <AccountClock now={initialNow} timeZone={initialAccount.timeZone}>{children}</AccountClock>
                        <span id={FIRST_PAGE_END_ID} hidden />
                      </AccountPreload>
                    </NotificationsPreload>
                  </SidebarPreferenceProvider>
                </KeyboardPlatformProvider>
              </SessionCookieProvider>
              <ThrottleScreen />
              <DesktopWindowBar />
            </RouteContext>
          </NextIntlClientProvider>
        </PostHogProvider>
      </body>
    </html>
  )
}
