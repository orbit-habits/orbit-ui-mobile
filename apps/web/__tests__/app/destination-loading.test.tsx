import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AnchorHTMLAttributes, ComponentType } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeConfig } from 'next/dist/server/config-shared'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { SHELL_DESTINATION_IDS, SHELL_DESTINATION_PATHS, SHELL_ROOT_PATHS } from '@orbit/shared/utils'
import nextConfig from '../../next.config'
import { TodayProvider } from '@/app/(app)/today-provider'
import { createQueryClient } from '@/lib/query-client'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { ShellWide } from '@/components/shell/shell-wide'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}))

const linkProps = vi.hoisted(() => [] as { prefetch?: unknown, unstable_dynamicOnHover?: boolean }[])
vi.mock('next/link', () => ({ default: ({ prefetch, unstable_dynamicOnHover, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & (typeof linkProps)[number]) => {
  linkProps.push({ prefetch, unstable_dynamicOnHover })
  return <a {...props} />
} }))

const APP_DIR = resolve(import.meta.dirname, '../../app/(app)')

/** The folder that holds the page of a destination: the route folder, or a route group directly under it. */
export function destinationPageDir(appDir: string, route: string): string | null {
  const routeDir = join(appDir, route)
  if (existsSync(join(routeDir, 'page.tsx'))) return routeDir
  if (!existsSync(routeDir)) return null
  const group = readdirSync(routeDir).find((name) => /^\(.+\)$/.test(name) && existsSync(join(routeDir, name, 'page.tsx')))
  return group ? join(routeDir, group) : null
}

export function routesWithoutLoading(appDir: string, routes: readonly string[]): string[] {
  return routes.filter((route) => {
    const dir = destinationPageDir(appDir, route)
    return !dir || !existsSync(join(dir, 'loading.tsx'))
  })
}

function loaderFor(route: string): Promise<{ default: ComponentType }> {
  return import(/* @vite-ignore */ join(destinationPageDir(APP_DIR, route)!, 'loading.tsx'))
}

afterEach(cleanup)

describe('destination loading boundaries', () => {
  it('requires a loading.tsx next to the page of each destination and rejects a route without one', () => {
    expect(routesWithoutLoading(APP_DIR, SHELL_ROOT_PATHS)).toEqual([])
    expect(routesWithoutLoading(APP_DIR, ['/notifications'])).toEqual(['/notifications'])
  })

  it.each(SHELL_DESTINATION_IDS)('renders the existing %s skeleton from its loading.tsx', async (id) => {
    const { default: Loading } = await loaderFor(SHELL_DESTINATION_PATHS[id])
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
      <QueryClientProvider client={createQueryClient()}><TodayProvider><Loading /></TodayProvider></QueryClientProvider>
    </NextIntlClientProvider>)
    vi.unstubAllGlobals()

    const heading = { hoje: ptBR.nav.today, calendario: ptBR.nav.calendar, progresso: ptBR.progressScreen.title, perfil: ptBR.nav.profile }[id]
    expect(screen.getByRole('heading', { level: 1, name: heading, hidden: true })).toBeInTheDocument()
    if (id === 'hoje') expect(screen.getByRole('status', { name: ptBR.profile.loading })).toHaveAttribute('aria-busy', 'true')
    if (id === 'calendario') expect(within(screen.getByTestId('calendar-grid-card')).getByRole('progressbar')).toBeInTheDocument()
    if (id === 'progresso') expect(screen.getByRole('progressbar', { name: ptBR.progressScreen.loading })).toHaveAttribute('aria-busy', 'true')
    if (id === 'perfil') expect(within(screen.getByTestId('profile-settings-groups')).getByRole('progressbar', { name: ptBR.profile.loading })).toBeInTheDocument()
  })

  it('keeps a child route such as /progress/goals outside the overview loading boundary', () => {
    expect(destinationPageDir(APP_DIR, '/progress')).toBe(join(APP_DIR, 'progress', '(overview)'))
    expect(existsSync(join(APP_DIR, 'progress', 'loading.tsx'))).toBe(false)
    expect(existsSync(join(APP_DIR, 'profile', 'loading.tsx'))).toBe(false)
    expect(existsSync(join(APP_DIR, 'loading.tsx'))).toBe(false)
  })
})

describe('destination prefetch and router cache', () => {
  it('prefetches each tab and sidebar row up to its loading boundary in view and in full on hover', async () => {
    expect((await normalizeConfig('phase-production-build', nextConfig)).experimental?.dynamicOnHover).toBe(true)
    const items = SHELL_DESTINATION_IDS.map((id) => ({ id, label: id, href: SHELL_DESTINATION_PATHS[id] }))
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC"><ShellWide items={items} activeId="hoje" navLabel="nav"
      astraRow={{ label: 'Astra', onOpen: vi.fn() }} tabBar={<BottomTabBar label="tabs" activeId="hoje" onSelect={vi.fn()} items={items} />} /></NextIntlClientProvider>)
    expect(linkProps).toEqual(Array(8).fill({ prefetch: undefined, unstable_dynamicOnHover: true }))
  })

  it('keeps a visited dynamic destination in the client router cache for the 5 minute query staleTime', async () => {
    const config = await normalizeConfig('phase-production-build', nextConfig)
    expect(config.experimental?.staleTimes?.dynamic).toBe(300)
  })
})
