import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarketingConsentSection } from '@/components/marketing-consent/marketing-consent-section'
import { createMarketingConsentTestState } from '@/__tests__/support/marketing-consent-doubles'

const consentState = vi.hoisted(() => ({ current: null as ReturnType<typeof createMarketingConsentTestState> | null }))
function getConsentState() {
  consentState.current ??= createMarketingConsentTestState()
  return consentState.current
}

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: (input: unknown) => getConsentState().performQueuedApiMutation(input) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: getConsentState().profile, patchProfile: getConsentState().patchProfile }) }))
vi.mock('@tanstack/react-query', async () => ({
  useMutation: (await import('@/__tests__/support/marketing-consent-doubles')).createOptimisticBooleanUseMutationMock(),
}))

vi.mock('@/components/ui/list-row', () => ({
  ListRow: ({ title, toggle }: import('@orbit/shared/contracts/lists').ListRowProps) =>
    React.createElement('SettingsRowStub', {}, React.createElement('SwitchStub', { label: title, ...toggle })),
}))

vi.mock('@/components/ui/switch', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/ui/switch')>(),
  Switch: ({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) =>
    React.createElement('SwitchStub', { checked, onChange }),
}))

const TestRenderer = require('react-test-renderer')

type RenderedNode = {
  type: unknown
  props: { checked?: boolean; onChange?: (checked: boolean) => void } & Record<string, unknown>
}
type RenderedTree = {
  root: { findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[] }
  unmount: () => void
}

let currentTree: RenderedTree | null = null

function getSwitch(tree: RenderedTree) {
  const node = tree.root.findAll((candidate) => candidate.type === 'SwitchStub')[0]
  if (!node) throw new Error('SwitchStub not rendered')
  return node
}

async function render() {
  await TestRenderer.act(async () => {
    currentTree = TestRenderer.create(<MarketingConsentSection />)
    await Promise.resolve()
  })
  return currentTree!
}

describe('MarketingConsentSection (mobile)', () => {
  beforeEach(() => {
    getConsentState().reset()
  })

  afterEach(() => {
    if (currentTree) {
      TestRenderer.act(() => currentTree!.unmount())
      currentTree = null
    }
  })

  it('asks for an explicit answer when consent has never been decided', async () => {
    getConsentState().profile = { marketingEmailConsent: null }
    const tree = await render()
    expect(tree.root.findAll((candidate) => candidate.type === 'SwitchStub')).toHaveLength(0)
    expect(
      tree.root.findAll((candidate) => candidate.props.testID === 'button-secondary-sm').length,
    ).toBeGreaterThan(0)
    expect(
      tree.root.findAll((candidate) => candidate.props.testID === 'button-ghost-sm').length,
    ).toBeGreaterThan(0)
  })

  it('keeps the default answered settings row', async () => {
    getConsentState().profile = { marketingEmailConsent: false }
    const tree = await render()
    expect(tree.root.findAll((node) => node.type === 'SettingsRowStub')).toHaveLength(1)
  })

  it('reflects explicit consent off', async () => {
    getConsentState().profile = { marketingEmailConsent: false }
    const tree = await render()
    expect(getSwitch(tree).props.checked).toBe(false)
  })

  it('reflects consent on when the profile opted in', async () => {
    getConsentState().profile = { marketingEmailConsent: true }
    const tree = await render()
    expect(getSwitch(tree).props.checked).toBe(true)
  })

  it('opts in through the offline queue and patches optimistically', async () => {
    getConsentState().profile = { marketingEmailConsent: false }
    const tree = await render()

    await TestRenderer.act(async () => {
      getSwitch(tree).props.onChange?.(true)
      await Promise.resolve()
    })

    expect(getConsentState().performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'setMarketingConsent',
        scope: 'profile',
        payload: { enabled: true },
        dedupeKey: 'profile-marketing-consent',
      }),
    )
    expect(getConsentState().patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: true })
  })

  it('rolls the optimistic patch back when the mutation fails', async () => {
    getConsentState().profile = { marketingEmailConsent: true }
    getConsentState().performQueuedApiMutation.mockRejectedValueOnce(new Error('network'))
    const tree = await render()

    await TestRenderer.act(async () => {
      getSwitch(tree).props.onChange?.(false)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(getConsentState().patchProfile).toHaveBeenNthCalledWith(1, { marketingEmailConsent: false })
    expect(getConsentState().patchProfile).toHaveBeenLastCalledWith({ marketingEmailConsent: true })
  })
})
