export const ROUTE_TITLE_KEYS = {
  '/': 'nav.today',
  '/about': 'about.title',
  '/calendar': 'nav.calendar',
  '/habits/new': 'habits.form.newHabit',
  '/habits/[id]': 'habits.detail.screenTitle',
  '/notifications': 'notifications.title',
  '/profile': 'nav.profile',
  '/profile/account': 'profile.submenus.account',
  '/profile/preferences': 'profile.submenus.preferences',
  '/profile/ai': 'profile.groups.astra',
  '/profile/notifications': 'profile.groups.notifications',
  '/progress': 'nav.progress',
  '/progress/streak': 'progressScreen.sections.streak',
  '/progress/goals': 'progressScreen.sections.goals',
  '/progress/goals/[id]': 'goals.detail.screenTitle',
  '/progress/achievements': 'progressScreen.sections.achievements',
  '/search': 'habits.search.title',
  '/support': 'profile.support.title',
  '/upgrade': 'upgrade.pitchTitle',
  '/wrapped': 'wrapped.title',
  '/auth-callback': 'auth.signIn',
  '/auth-callback/notion': 'profile.connections.notion',
  '/login': 'auth.signIn',
  '/onboarding': 'habits.form.newHabit',
  '/delete-account': 'deleteAccount.title',
  '/privacy': 'privacy.title',
  '/terms': 'terms.title',
  '/chat': 'chat.title',
  '/r/[code]': 'auth.signIn',
  '/step-up': 'stepUp.title',
  '/turnstile-bridge': 'auth.signIn',
  '/[...missing]': 'notFoundPage.title',
} as const

export type TitledRoute = keyof typeof ROUTE_TITLE_KEYS

export const SERVER_TITLED_ROUTES: readonly TitledRoute[] = [
  '/', '/notifications', '/[...missing]', '/chat', '/r/[code]', '/step-up', '/turnstile-bridge',
]

export function resolveTitledRoute(pathname: string): TitledRoute {
  const canonicalPathname = pathname.replace(/\/+$/, '') || '/'
  if (Object.hasOwn(ROUTE_TITLE_KEYS, canonicalPathname)) return canonicalPathname as TitledRoute
  if (/^\/habits\/[^/]+$/.test(canonicalPathname)) return '/habits/[id]'
  if (/^\/progress\/goals\/[^/]+$/.test(canonicalPathname)) return '/progress/goals/[id]'
  if (/^\/r\/[^/]+$/.test(canonicalPathname)) return '/r/[code]'
  return '/[...missing]'
}

export function formatRouteTitle(surface: string): string {
  return `${surface} · Orbit`
}
