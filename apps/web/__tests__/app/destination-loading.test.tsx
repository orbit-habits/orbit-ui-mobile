import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ComponentType } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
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
    expect(routesWithoutLoading(SHELL_ROOT_PATHS)).toEqual([])
    expect(routesWithoutLoading(['/notifications', '/missing-route'])).toEqual(['/notifications', '/missing-route'])
  })

  it.each(SHELL_DESTINATION_IDS)('renders the existing %s skeleton from its loading.tsx', async (id) => {
    const { default: Loading } = await loaderFor(SHELL_DESTINATION_PATHS[id])
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
      <QueryClientProvider client={createQueryClient()}><TodayProvider><Loading /></TodayProvider></QueryClientProvider>
    </NextIntlClientProvider>)

    const labels = { hoje: ptBR.common.loading, calendario: ptBR.common.loading, progresso: ptBR.progressScreen.loading, perfil: ptBR.profile.loading }
    const shapes = { hoje: 'day', calendario: 'month', progresso: 'sun', perfil: 'settings' }
    const bar = screen.getByRole('progressbar', { name: labels[id], hidden: true })
    expect(bar).toHaveAttribute('aria-busy', 'true')
    const skeleton = bar.closest('[data-page-skeleton]')
    expect(skeleton).toHaveAttribute('data-page-skeleton', shapes[id])
    expect(skeleton!.closest('[data-screen]')).toHaveAttribute('data-screen', id === 'calendario' ? 'page' : 'loading')
    expect(screen.getAllByRole('progressbar', { hidden: true })).toHaveLength(1)
    if (id === 'calendario') expect(skeleton!.querySelectorAll(':scope > small')).toHaveLength(7)
  })

  it('keeps a child route such as /progress/goals outside the overview loading boundary', () => {
    expect(destinationPageDir(SHELL_DESTINATION_PATHS.progresso)).toBe(join(APP_DIR, 'progress', '(overview)'))
    expect(existsSync(join(APP_DIR, 'progress', 'loading.tsx'))).toBe(false)
    expect(existsSync(join(APP_DIR, 'profile', 'loading.tsx'))).toBe(false)
    expect(existsSync(join(APP_DIR, 'loading.tsx'))).toBe(false)
  })
})
