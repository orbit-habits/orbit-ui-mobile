import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ComponentType } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { SHELL_DESTINATION_IDS, SHELL_DESTINATION_PATHS, SHELL_ROOT_PATHS } from '@orbit/shared/utils'
import { TodayProvider } from '@/app/(app)/today-provider'
import { createQueryClient } from '@/lib/query-client'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}))

const APP_DIR = resolve(import.meta.dirname, '../../app/(app)')

const DESTINATIONS_STILL_WITHOUT_A_BOUNDARY: readonly string[] = [SHELL_DESTINATION_PATHS.hoje]

function destinationPageDir(route: string): string | null {
  const routeDir = join(APP_DIR, route)
  if (existsSync(join(routeDir, 'page.tsx'))) return routeDir
  if (!existsSync(routeDir)) return null
  const group = readdirSync(routeDir).find((name) => /^\(.+\)$/.test(name) && existsSync(join(routeDir, name, 'page.tsx')))
  return group ? join(routeDir, group) : null
}

function routesWithoutLoading(routes: readonly string[]): string[] {
  return routes.filter((route) => {
    const dir = destinationPageDir(route)
    return !dir || !existsSync(join(dir, 'loading.tsx'))
  })
}

function loaderFor(route: string): Promise<{ default: ComponentType }> {
  return import(/* @vite-ignore */ join(destinationPageDir(route)!, 'loading.tsx'))
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('destination loading boundaries', () => {
  it('requires a loading.tsx next to the page of each destination and rejects a route without one', () => {
    expect(routesWithoutLoading(SHELL_ROOT_PATHS)).toEqual(DESTINATIONS_STILL_WITHOUT_A_BOUNDARY)
    expect(routesWithoutLoading(['/notifications', '/missing-route'])).toEqual(['/notifications', '/missing-route'])
  })

  it.each(SHELL_DESTINATION_IDS.filter((id) => !DESTINATIONS_STILL_WITHOUT_A_BOUNDARY.includes(SHELL_DESTINATION_PATHS[id])))('renders the existing %s skeleton from its loading.tsx', async (id) => {
    const { default: Loading } = await loaderFor(SHELL_DESTINATION_PATHS[id])
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
      <QueryClientProvider client={createQueryClient()}><TodayProvider><Loading /></TodayProvider></QueryClientProvider>
    </NextIntlClientProvider>)

    const names = { hoje: ptBR.nav.today, calendario: ptBR.nav.calendar, progresso: ptBR.progressScreen.title, perfil: ptBR.nav.profile }
    const heading = screen.getByRole('heading', { level: 1, name: names[id], hidden: true })
    expect(heading.closest('[data-route-loading]')).not.toBeNull()
    if (id === 'hoje') expect(screen.getByRole('status', { name: ptBR.profile.loading })).toHaveAttribute('aria-busy', 'true')
    if (id === 'calendario') {
      const grid = screen.getByTestId('calendar-grid-card')
      const header = screen.getByTestId('calendar-header-group')
      expect(within(grid).getByRole('progressbar')).toBeInTheDocument()
      expect(screen.getByTestId('calendar-shell-header')).toBeInTheDocument()
      expect(header.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(header.closest('[inert]')).not.toBeNull()
      expect(within(header).getByRole('radio', { name: ptBR.calendar.view.month, hidden: true })).toBeChecked()
    }
    if (id === 'progresso') expect(screen.getByRole('progressbar', { name: ptBR.progressScreen.loading })).toHaveAttribute('aria-busy', 'true')
    if (id === 'perfil') expect(within(screen.getByTestId('profile-settings-groups')).getByRole('progressbar', { name: ptBR.profile.loading })).toBeInTheDocument()
  })

  it('keeps a child route such as /progress/goals outside the overview loading boundary', () => {
    expect(destinationPageDir(SHELL_DESTINATION_PATHS.progresso)).toBe(join(APP_DIR, 'progress', '(overview)'))
    expect(existsSync(join(APP_DIR, 'progress', 'loading.tsx'))).toBe(false)
    expect(existsSync(join(APP_DIR, 'profile', 'loading.tsx'))).toBe(false)
    expect(existsSync(join(APP_DIR, 'loading.tsx'))).toBe(false)
  })
})
