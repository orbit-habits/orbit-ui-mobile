import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { useTranslations } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import RootLayout from '@/app/layout'
import { GET } from '@/app/texts/[file]/route'
import getRequestConfig from '@/i18n/request'

const request = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => name === 'i18n_locale' ? { value: request.locale } : undefined }),
  headers: async () => new Headers(),
}))
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
vi.mock('next/font/local', () => ({ default: () => ({ variable: '' }) }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/login',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next-intl/server', () => ({
  getRequestConfig: (factory: () => Promise<unknown>) => factory,
  getLocale: async () => request.locale,
  getMessages: async () => (await getRequestConfig({ requestLocale: Promise.resolve(undefined) })).messages,
}))

const LANGUAGES = [{ locale: 'en', catalog: en }, { locale: 'pt-BR', catalog: ptBR }] as const

function EveryScreen() {
  const t = useTranslations()
  return <p>{t('privacy.title')} {t('terms.title')}</p>
}

const sentProps = (element: ReactNode) => JSON.stringify(element)

beforeEach(() => { request.locale = 'en' })

describe('the texts of one document', () => {
  it.each(LANGUAGES)('names one file that holds every text in $locale, and sends none inside the document', async ({ locale, catalog }) => {
    request.locale = locale
    const layout = await RootLayout({ children: <EveryScreen /> })
    const page = new DOMParser().parseFromString(renderToString(layout), 'text/html')
    const link = page.querySelector<HTMLLinkElement>('link[rel="preload"][as="fetch"]')!

    const file = await GET(new Request(new URL(link.getAttribute('href')!, 'http://localhost')))

    expect(await file.json()).toEqual(JSON.parse(JSON.stringify(catalog)))
    expect(file.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(page.querySelector('p')!.textContent).toBe(`${catalog.privacy.title} ${catalog.terms.title}`)
    expect(sentProps(layout)).toContain(link.getAttribute('href'))
    expect(sentProps(layout)).not.toContain(catalog.privacy.title)
  })

  it.each(['/texts/en.0000000000000000.json', '/texts/fr.0000000000000000.json', '/texts/en.json'])('never answers %s with other texts', async (path) => {
    const file = await GET(new Request(new URL(path, 'http://localhost')))

    expect(file.status).toBe(404)
    expect(file.headers.get('cache-control')).toBe('no-store')
  })
})
