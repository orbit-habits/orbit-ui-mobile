import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '../../../../packages/shared/src/i18n/en.json'
import ptBR from '../../../../packages/shared/src/i18n/pt-BR.json'
import PrivacyScreen from '@/app/privacy'

const TestRenderer = require('react-test-renderer')

type TestNode = {
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

const translations = vi.hoisted<{ messages: Record<string, unknown> }>(() => ({
  messages: {},
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let value: unknown = translations.messages
      for (const segment of key.split('.')) {
        value = (value as Record<string, unknown>)[segment]
      }
      return value as string
    },
    i18n: { language: 'en' },
  }),
}))

vi.mock('react-native-safe-area-context', async (original) => ({
  ...await original<typeof import('react-native-safe-area-context')>(),
  SafeAreaView: ({ children }: { children: React.ReactNode }) =>
    React.createElement('SafeAreaView', null, children),
}))

vi.mock('@/hooks/use-go-back-or-fallback', () => ({
  useGoBackOrFallback: () => vi.fn(),
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => boolean) =>
    selector({ isAuthenticated: false }),
}))

translations.messages = en
afterEach(() => { translations.messages = en })

const SECTION_METADATA_KEYS = new Set(['title', 'intro'])

function disclosureValues(section: Record<string, string>) {
  return Object.entries(section)
    .filter(([key]) => !SECTION_METADATA_KEYS.has(key))
    .map(([, value]) => value)
}

function rendersText(root: TestNode, text: string) {
  return root.findAll(
    (node) => typeof node.props.children === 'string' && node.props.children.includes(text),
  ).length > 0
}

describe('PrivacyScreen disclosures', () => {
  it.each([
    ['en', en],
    ['pt-BR', ptBR],
  ])('renders cookies, consent, and withdrawal alongside processors in %s', (_locale, messages) => {
    translations.messages = messages
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    expect(messages.privacy).toHaveProperty('cookies')
    for (const disclosure of Object.values(messages.privacy.cookies)) {
      expect(rendersText(tree!.root, disclosure)).toBe(true)
    }
    expect(rendersText(tree!.root, messages.privacy.thirdParty.sentry)).toBe(true)
    const textNodes = tree!.root.findAll((node) => typeof node.props.children === 'string')
    const text = textNodes.map((node) => node.props.children).join(' ')
    expect(text).not.toMatch(/astr[a]/i)
    expect(text.indexOf(messages.privacy.thirdParty.posthog)).toBeLessThan(text.indexOf(messages.privacy.cookies.title))
    expect(text.indexOf(messages.privacy.cookies.title)).toBeLessThan(text.indexOf(messages.privacy.retention.title))
  })

  it('renders the new processor and retention disclosures on mobile', () => {
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    const disclosures = [
      ...disclosureValues(en.privacy.thirdParty).filter((value) => value !== en.privacy.thirdParty.stripe),
      ...disclosureValues(en.privacy.retention),
    ]
    for (const disclosure of disclosures) {
      expect(rendersText(tree!.root, disclosure)).toBe(true)
    }
    expect(rendersText(tree!.root, en.privacy.thirdParty.posthog)).toBe(true)
    expect(rendersText(tree!.root, en.privacy.retention.syncRecords)).toBe(true)
    expect(rendersText(tree!.root, en.privacy.retention.afterDeletion)).toBe(true)
  })

  it.each([
    ['en', en, 'Device data: a push notification token (to deliver reminders) and Android and iOS crash reports with device and OS details, a random installation ID, and an approximate city inferred from the request IP address. These reports do not include your name, email, or account details.'],
    ['pt-BR', ptBR, 'Dados do dispositivo: um token de notificação push (para enviar lembretes) e relatórios de falhas no Android e no iOS com informações do aparelho e do sistema, um identificador aleatório da instalação e a cidade aproximada, estimada pelo endereço IP da conexão. Esses relatórios não incluem nome, e-mail nem dados da conta.'],
  ])('omits retired ad disclosures while retaining device disclosures in %s', (_locale, messages, deviceDisclosure) => {
    translations.messages = messages
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    const text = tree!.root.findAll((node) => typeof node.props.children === 'string')
      .map((node) => node.props.children).join(' ')
    expect(text).not.toMatch(/AdMob|ad SDK|SDK de anúncios|advertising identifier|identificador de publicidade|privacy\.thirdParty\.admob/i)
    expect(messages.privacy.thirdParty).not.toHaveProperty('admob')
    expect(messages.privacy.dataCollected.device).toBe(deviceDisclosure)
    expect(rendersText(tree!.root, deviceDisclosure)).toBe(true)
    expect(rendersText(tree!.root, messages.privacy.thirdParty.googlePlay)).toBe(true)
  })

  it.each([
    ['en', en, /iOS/, /voice input/i],
    ['pt-BR', ptBR, /iOS/, /entrada por voz/i],
  ])('names iOS crash reports and the voice audio upload in %s', (_locale, messages, iosPattern, voicePattern) => {
    translations.messages = messages
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    expect(messages.privacy.dataCollected.device).toMatch(iosPattern)
    expect(messages.privacy.thirdParty.sentry).toMatch(iosPattern)
    expect(messages.privacy.thirdParty.openai).toMatch(/OpenAI/)
    expect(messages.privacy.thirdParty.openai).toMatch(voicePattern)
    expect(rendersText(tree!.root, messages.privacy.dataCollected.device)).toBe(true)
    expect(rendersText(tree!.root, messages.privacy.thirdParty.sentry)).toBe(true)
    expect(rendersText(tree!.root, messages.privacy.thirdParty.openai)).toBe(true)
  })

  it.each([
    ['en', en, 'on Android', 'on iOS and in the Mac app', 'in the Windows app', 'in the web app'],
    ['pt-BR', ptBR, 'no Android', 'no iOS e no app para Mac', 'no app para Windows', 'no aplicativo web'],
  ])('names the push service of every platform in %s', (_locale, messages, android, appleDevices, windows, browser) => {
    translations.messages = messages
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    const { firebase, apple, wns, webPush } = messages.privacy.thirdParty
    expect(firebase).toContain('Firebase Cloud Messaging')
    expect(firebase).toContain(android)
    expect(firebase).not.toMatch(/iOS|Mac|Windows|web/)
    expect(apple).toContain('Apple Push Notification service')
    expect(apple).toContain(appleDevices)
    expect(wns).toContain('Microsoft Windows Push Notification Services')
    expect(wns).toContain(windows)
    for (const pushService of ['Google', 'Mozilla', 'Apple', 'Microsoft']) {
      expect(webPush).toContain(pushService)
    }
    expect(webPush).toContain(browser)
    for (const disclosure of [firebase, apple, wns, webPush]) {
      expect(rendersText(tree!.root, disclosure)).toBe(true)
    }
  })

  it.each([
    ['en', en, 'Last updated: December 2026'],
    ['pt-BR', ptBR, 'Última atualização: dezembro de 2026'],
  ])('shows the current update month in %s', (_locale, messages, lastUpdated) => {
    translations.messages = messages
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    expect(messages.privacy.lastUpdated).toBe(lastUpdated)
    expect(rendersText(tree!.root, lastUpdated)).toBe(true)
  })

  it('shows the cutover processors and data locations', () => {
    let tree: { root: TestNode } | undefined
    TestRenderer.act(() => {
      tree = TestRenderer.create(<PrivacyScreen />)
    })

    expect(en.privacy.thirdParty).toEqual(expect.objectContaining({
      ses: expect.stringContaining('Amazon SES'),
      s3: expect.stringContaining('Amazon S3'),
      render: expect.stringContaining('Render'),
      turnstile: expect.stringContaining('Cloudflare Turnstile'),
    }))
    expect(en.privacy.thirdParty).not.toHaveProperty('resend')
    expect(en.privacy.thirdParty).not.toHaveProperty('vercel')
    expect(en.privacy.dataResidency.body).toContain('Ohio')
    expect(en.privacy.dataResidency.body).toContain('us-east-2')
    expect(rendersText(tree!.root, en.privacy.dataResidency.body)).toBe(true)
  })
})

it.each([['en', en], ['pt-BR', ptBR]] as const)('renders Notion access and retention disclosures in %s', (_locale, messages) => {
  translations.messages = messages
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<PrivacyScreen />) })
  expect(rendersText(tree.root, messages.privacy.thirdParty.notion)).toBe(true)
  expect(rendersText(tree.root, messages.privacy.retention.notion)).toBe(true)
  TestRenderer.act(() => tree.unmount())
  translations.messages = en
})
