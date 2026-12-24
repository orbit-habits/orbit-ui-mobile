import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { testI18n } from '@/__tests__/support/i18n'
import { createTokensV2 } from '@/lib/theme'
import { MarketingConsentSection } from '@/components/marketing-consent/marketing-consent-section'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { EditNameScreen } from '@/app/(tabs)/profile/_components/edit-name-screen'

const mocks = vi.hoisted(() => ({ language: 'en', consent: null as boolean | null, mutate: vi.fn(), patchProfile: vi.fn() }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { name: 'Ada', email: 'ada@example.com', marketingEmailConsent: mocks.consent }, patchProfile: mocks.patchProfile, invalidate: vi.fn() }),
}))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: (...args: unknown[]) => mocks.mutate(...args) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/ui/app-text-input', () => ({ AppTextInput: (props: Record<string, unknown>) => React.createElement('TextInput', props) }))

interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode }
const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<void>): Promise<void> } = require('react-test-renderer')

async function render(node: React.ReactNode): Promise<TestTree> {
  let tree!: TestTree
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  await TestRenderer.act(async () => { tree = TestRenderer.create(<QueryClientProvider client={client}>{node}</QueryClientProvider>); await Promise.resolve() })
  return tree
}
const hosts = (tree: TestTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
const texts = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'Text').map(textOf)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.consent = null
  mocks.mutate.mockResolvedValue(undefined)
})
afterEach(() => { mocks.language = 'en' })

describe.each([{ language: 'en', messages: en }, { language: 'pt-BR', messages: ptBR }] as const)('Android Perfil settings in $language', ({ language, messages }) => {
  const buttonNamed = (tree: TestTree, label: string) => hosts(tree).find((node) => node.props.accessibilityRole === 'button' && textOf(node) === label)!

  it.each([
    ['accept', true],
    ['decline', false],
  ] as const)('answers the product email question with its %s way', async (way, enabled) => {
    mocks.language = language
    const tree = await render(<MarketingConsentSection />)
    expect(texts(tree)).toContain(messages.profile.marketingEmails.question)
    await TestRenderer.act(async () => { (buttonNamed(tree, messages.profile.marketingEmails[way]).props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
    expect(mocks.patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: enabled })
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ type: 'setMarketingConsent', payload: { enabled } }))
  })

  it('shows the product email choice as one switch once it is answered', async () => {
    mocks.language = language
    mocks.consent = true
    const tree = await render(<MarketingConsentSection />)
    expect(texts(tree)).toContain(messages.profile.marketingEmails.title)
    expect(texts(tree)).not.toContain(messages.profile.marketingEmails.question)
    expect(hosts(tree).some((node) => node.props.accessibilityRole === 'button' && textOf(node) === messages.profile.marketingEmails.accept)).toBe(false)
  })

  it('asks the name as one sentence and labels the field once, for a screen reader', async () => {
    mocks.language = language
    const tree = await render(<EditNameScreen open onClose={vi.fn()} />)
    expect(hosts(tree).find((node) => node.type === 'TextInput')?.props.accessibilityLabel).toBe(messages.profile.editName.label)
    expect(texts(tree).filter((text) => text === messages.profile.editName.label)).toHaveLength(1)
    expect(texts(tree)).toContain('Ada')
  })

  it('draws a skeleton and no spinner while the push devices load', async () => {
    mocks.language = language
    const tree = await render(<PushDevicesRow tokens={createTokensV2('purple', 'dark')} count={undefined} max={undefined} currentDeviceRegistered={false} supported loading error={false} permissionStatus={null} registrationStatus="idle" onToggle={vi.fn()} onOpenSettings={vi.fn()} onRetry={vi.fn()} />)
    expect(hosts(tree).some((node) => node.props.accessibilityRole === 'progressbar' && node.props.accessibilityLabel === messages.profile.loading)).toBe(true)
    expect(hosts(tree).some((node) => node.type === 'ActivityIndicator')).toBe(false)
    expect(texts(tree)).not.toContain(messages.profile.loading)
  })
})
