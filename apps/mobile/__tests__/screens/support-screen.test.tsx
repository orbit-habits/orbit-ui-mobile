import { controlStyle } from '@/__tests__/support/press-feedback'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'

import SupportScreen from '@/app/support'
import { getAppVersion } from '@/lib/app-version'
import { i18n } from '@/lib/i18n'
import { __resetTestHostConfig, __setFocusImpl, __setTouchMode, __setWindowDimensions } from '../../test-mocks/react-native'
import { focusHost, withFocusProvenance } from '../support/focus-provenance'
import { findAnswers, pressAnswer } from '../support/kit-answers'

const TestRenderer = require('react-test-renderer')

type TestNode = {
  type: unknown
  parent: TestNode | null
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

const mocks = vi.hoisted(() => ({
  apiClient: vi.fn(),
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  isOnline: true,
  profile: null as ReturnType<typeof createMockProfile> | null,
  profileFailed: false,
  goBack: vi.fn(),
  routerPush: vi.fn(),
  focusInput: vi.fn(),
  focusSubject: vi.fn(),
  announceForAccessibility: vi.fn(),
  nativeVersion: null as string | null,
  expoVersion: new Map<string, string>().get('version'),
  translations: new Map<string, string>(),
}))

vi.mock('expo-application', () => ({
  get nativeApplicationVersion() {
    return mocks.nativeVersion
  },
}))

vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return mocks.expoVersion ? { version: mocks.expoVersion } : undefined
    },
  },
}))

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  const ReactModule = await import('react')
  return {
    ...actual,
    AccessibilityInfo: {
      ...actual.AccessibilityInfo,
      announceForAccessibility: (...args: unknown[]) =>
        mocks.announceForAccessibility(...args),
    },
    TextInput: ReactModule.forwardRef((props: Record<string, unknown>, ref) => {
      ReactModule.useImperativeHandle(ref, () => ({
        focus: () => mocks.focusInput(props.accessibilityLabel),
      }))
      return ReactModule.createElement('TextInput', props)
    }),
  }
})

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      mocks.translations.get(key) ?? (params ? `${key}(${JSON.stringify(params)})` : key),
  }),
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (...args: unknown[]) => mocks.getItem(...args),
    setItem: (...args: unknown[]) => mocks.setItem(...args),
    removeItem: (...args: unknown[]) => mocks.removeItem(...args),
  },
}))

vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.isOnline }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: mocks.profile, isError: mocks.profileFailed }) }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => mocks.goBack }))
vi.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRouter: () => ({ push: mocks.routerPush }) }))

const tokensProxy = new Proxy({}, { get: () => '#111111' }) as Record<string, string>
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))
vi.mock('@/lib/theme', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, createTokensV2: () => tokensProxy, tintFromPrimary: () => '#222222' }
})

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: (props: React.PropsWithChildren<{ edges?: readonly string[] }>) =>
    React.createElement('SafeAreaView', props, props.children),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('@/components/ui/offline-unavailable-state', () => ({
  OfflineUnavailableState: () => React.createElement('OfflineUnavailableState'),
}))

async function renderScreen() {
  let tree: { root: TestNode; update: (element: React.ReactElement) => void; unmount: () => void } | undefined
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(withFocusProvenance(<SupportScreen />))
    await Promise.resolve()
    await Promise.resolve()
  })
  return tree!
}

function findInputByLabel(root: TestNode, label: string) {
  return root.findAll(
    (node) =>
      node.props.accessibilityLabel === label && typeof node.props.onChangeText === 'function',
  )[0]
}

function findReplyEmail(root: TestNode) {
  return root.findAll((node) => node.type === Pressable && String(node.props.accessibilityLabel).startsWith('profile.support.email'))[0]
}

function findSendButton(root: TestNode) {
  return root.findAll(
    (node) => node.type === Pressable && node.props.accessibilityRole === 'button' && node.findAll((child) => child.props.children === 'profile.support.send').length > 0,
  )[0]
}

function findSubjectChoices(root: TestNode) {
  return findAnswers(root)
}

async function selectSubject(root: TestNode, index = 0) {
  await pressAnswer(root, index)
}

function sentRequestBody() {
  const request = mocks.apiClient.mock.calls[0]?.[1] as { body: string } | undefined
  if (!request) throw new Error('Expected a support request')
  return JSON.parse(request.body) as Record<string, unknown>
}

describe('SupportScreen', () => {
  for (const messages of [ptBR, en]) {
    it.each([320, 360, 384, 412])('keeps localized subject answers whole at %ipx', async (width) => {
      __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
      for (const [subject, words] of Object.entries(messages.profile.support.subjects)) {
        mocks.translations.set(`profile.support.subjects.${subject}.option`, (words as { option: string }).option)
      }
      const tree = await renderScreen()
      const answers = findSubjectChoices(tree.root)
      expect(answers).toHaveLength(4)
      for (const [index, words] of Object.values(messages.profile.support.subjects).entries()) {
        const option = (words as { option: string }).option
        expect(answers[index]!.props.accessibilityLabel).toBe(option)
        const text = answers[index]!.findAll((node) => node.type === Text && node.props.children === option)[0]!
        expect(text.props.numberOfLines).toBeUndefined()
        expect(text.props.ellipsizeMode).toBeUndefined()
        expect(text.props.allowFontScaling).not.toBe(false)
      }
    })
  }

  it('keeps the reply email intact and discloses it without changing the draft', async () => {
    const email = `${'a'.repeat(48)}@example.com`
    mocks.profile = createMockProfile({ email })
    const tree = await renderScreen()
    await selectSubject(tree.root)
    const message = findInputByLabel(tree.root, 'profile.support.message')!
    await TestRenderer.act(async () => {
      ;(message.props.onChangeText as (value: string) => void)('Saved message')
      await Promise.resolve()
    })
    const reply = () => tree.root.findAll((node) => node.type === Pressable && String(node.props.accessibilityLabel).startsWith('profile.support.email'))[0]!
    const text = () => tree.root.findAll((node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === email)[0]!
    expect(reply()).toBeDefined()
    expect(text().props.numberOfLines).toBe(1)
    expect(text().props.ellipsizeMode).toBe('tail')
    const style = controlStyle(reply())
    expect(style.minHeight).toBeGreaterThanOrEqual(48)
    expect(style.alignSelf).toBe('stretch')
    expect(style.paddingHorizontal).toBe(16)
    expect(style.paddingVertical).toBe(12)
    await TestRenderer.act(async () => {
      ;(reply().props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(text().props.numberOfLines).toBe(1)
    expect(reply().props.accessibilityState).toMatchObject({ expanded: true })
    await TestRenderer.act(async () => {
      ;(reply().props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(text().props.numberOfLines).toBe(1)
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.value).toBe('Saved message')
    expect(findSubjectChoices(tree.root)[0]!.props.accessibilityState).toMatchObject({ checked: true })
  })

  beforeEach(() => {
    vi.clearAllMocks()
    __resetTestHostConfig()
    __setTouchMode(false)
    __setFocusImpl((props) => mocks.focusSubject(props.accessibilityLabel))
    mocks.isOnline = true
    mocks.profile = createMockProfile()
    mocks.getItem.mockResolvedValue(null)
    mocks.setItem.mockResolvedValue(undefined)
    mocks.removeItem.mockResolvedValue(undefined)
    mocks.apiClient.mockResolvedValue(undefined)
    mocks.nativeVersion = null
    mocks.expoVersion = '1.1.4'
    mocks.translations.clear()
  })

  it.each([
    ['touch', true],
    ['keyboard', false],
  ] as const)('shows both errors on an empty %s submit and focuses the subject first without sending', async (_mode, touchMode) => {
    __setTouchMode(touchMode)
    const tree = await renderScreen()
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })
    for (const key of ['profile.support.subjectRequired', 'profile.support.messageRequired']) {
      expect(tree.root.findAll((node) => node.props.children === key)).not.toHaveLength(0)
    }
    expect(mocks.focusInput).not.toHaveBeenCalled()
    expect(findSubjectChoices(tree.root).every((choice) => !(choice.props.accessibilityState as { checked: boolean }).checked)).toBe(true)
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('names the page Support, apart from the About row label', async () => {
    mocks.translations.set('profile.support.title', en.profile.support.title)
    const tree = await renderScreen()
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Support')).not.toHaveLength(0)
  })

  it.each([en, ptBR])('shows each required error only after Send, with localized wording', async (messages) => {
    mocks.translations.set('common.required', messages.common.required)
    const tree = await renderScreen()
    expect(findSubjectChoices(tree.root)).toHaveLength(4)
    expect(findReplyEmail(tree.root)!.props.accessibilityHint).toContain('profile.support.emailLockedReason')
    expect(tree.root.findAll((node) => node.props.children === 'profile.support.subjectRequired')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.children === 'profile.support.messageRequired')).toHaveLength(0)
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(tree.root.findAll((node) => node.props.children === 'profile.support.subjectRequired')).not.toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.children === 'profile.support.messageRequired')).not.toHaveLength(0)
    expect(String(findInputByLabel(tree.root, 'profile.support.message')!.props.accessibilityHint)).toContain(messages.common.required)
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('does not render an editable name field', async () => {
    const tree = await renderScreen()
    expect(findInputByLabel(tree.root, 'profile.support.name')).toBeUndefined()
  })

  it('orders subject, message, and read-only reply email', async () => {
    const tree = await renderScreen()
    await selectSubject(tree.root)
    const controls = tree.root.findAll((node) =>
      node.props.accessibilityRole === 'radiogroup'
      || (node.type === Pressable && String(node.props.accessibilityLabel).startsWith('profile.support.email'))
      || (typeof node.props.onChangeText === 'function' && [
        'profile.support.message', 'profile.support.email',
      ].includes(node.props.accessibilityLabel as string)),
    )
    const labels = controls.map((node) => node.props.accessibilityLabel)
      .filter((label, index, all) => index === 0 || label !== all[index - 1])
    expect(labels).toEqual([
      'profile.support.subject', 'profile.support.message', `profile.support.email ${mocks.profile?.email ?? ''}`,
    ])
    expect(findReplyEmail(tree.root)!.props.disabled).toBe(false)
  })

  it('shows the message error when the empty message loses focus', async () => {
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onBlur as () => void)()
      await Promise.resolve()
    })
    expect(tree.root.findAll((node) => node.props.children === 'profile.support.messageRequired')).not.toHaveLength(0)
  })

  it('shows the message field from the start and keeps it after the subject is answered', async () => {
    const tree = await renderScreen()
    expect(findInputByLabel(tree.root, 'profile.support.message')).toBeDefined()
    await selectSubject(tree.root, 2)
    expect(findInputByLabel(tree.root, 'profile.support.message')).toBeDefined()
  })

  it('keeps the message field and the send action together on the desk', async () => {
    const tree = await renderScreen()
    await selectSubject(tree.root, 2)
    const desk = tree.root.findAll((node) => node.props.testID === 'desk')[0]!
    expect(findInputByLabel(desk, 'profile.support.message')).toBeDefined()
    expect(findSendButton(desk)).toBeDefined()
  })

  it('keeps a restored message visible when its draft has no subject', async () => {
    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: null, message: 'Saved message' }))
    const tree = await renderScreen()
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.value).toBe('Saved message')
  })

  it('keeps the restored message field mounted after its text is cleared', async () => {
    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: null, message: 'X' }))
    const tree = await renderScreen()
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onFocus as () => void)()
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (value: string) => void)('')
      await Promise.resolve()
    })
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.value).toBe('')
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onBlur as () => void)()
      await Promise.resolve()
    })
    expect(findInputByLabel(tree.root, 'profile.support.message')).toBeDefined()
    expect(tree.root.findAll((node) => node.props.children === 'profile.support.messageRequired')).not.toHaveLength(0)
  })

  it('hydrates the form from a persisted draft', async () => {
    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: 'Bug', message: 'It broke' }))
    const tree = await renderScreen()
    expect(
      (findSubjectChoices(tree.root)[3]!.props.accessibilityState as { checked: boolean }).checked,
    ).toBe(true)
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.value).toBe('It broke')
  })

  it('keeps subject rows free of list separators', async () => {
    const tree = await renderScreen()
    const group = tree.root.findAll(
      (node) => node.type === View && node.props.accessibilityRole === 'radiogroup'
        && node.props.accessibilityLabel === 'profile.support.subject',
    )[0]!
    const separators = group.findAll(
      (node) => node.type === View && node.props.style != null
        && !Array.isArray(node.props.style)
        && Object.hasOwn(node.props.style, 'borderTopWidth'),
    )
    expect(separators).toHaveLength(0)
  })

  it('uses a three-row message and a read-only account email display', async () => {
    const tree = await renderScreen()
    await selectSubject(tree.root)

    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.numberOfLines).toBe(3)
    expect(tree.root.findAll((node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === 'alex@example.com')).not.toHaveLength(0)
    expect(findReplyEmail(tree.root)!.props.disabled).toBe(false)
    expect(
      findReplyEmail(tree.root)!.props.accessibilityHint,
    ).toContain('profile.support.emailLockedReason')
    expect(
      tree.root.findAll(
        (node) => node.props.children === 'profile.support.emailLockedReason',
      ),
    ).not.toHaveLength(0)
  })

  it('renders four subject choices and sends the selected wording', async () => {
    await i18n.changeLanguage('en')
    const problemLabel = i18n.t('profile.support.subjects.problem.label')
    mocks.translations.set('profile.support.subjects.problem.label', problemLabel)
    const tree = await renderScreen()
    const choices = findSubjectChoices(tree.root)
    expect(choices).toHaveLength(4)
    expect(
      tree.root.findAll(
        (node) => node.props.children === 'profile.support.subjects.problem.description',
      ),
    ).toHaveLength(0)

    await TestRenderer.act(async () => {
      ;(choices[0]!.props.onPress as () => void)()
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (value: string) => void)('The log disappeared')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(sentRequestBody()).toMatchObject({
      subject: problemLabel,
      message: 'The log disappeared\n\nOrbit 1.1.4',
    })
  })

  it('uses press selection for subject answers', async () => {
    const tree = await renderScreen()
    let choices = findSubjectChoices(tree.root)
    expect(choices).toHaveLength(4)
    expect(choices.map((choice) => choice.props.accessibilityLabel)).toEqual([
      'profile.support.subjects.problem.option',
      'profile.support.subjects.billing.option',
      'profile.support.subjects.account.option',
      'profile.support.subjects.other.option',
    ])
    expect(choices.map((choice) => choice.props.accessibilityRole)).toEqual(['radio', 'radio', 'radio', 'radio'])
    expect(choices.map((choice) => (choice.props.accessibilityState as { checked: boolean }).checked)).toEqual([false, false, false, false])
    await pressAnswer(tree.root, 'profile.support.subjects.billing.option')
    choices = findSubjectChoices(tree.root)
    expect(choices.map((choice) => (choice.props.accessibilityState as { checked: boolean }).checked)).toEqual([false, true, false, false])
  })

  it('keeps subject entry on the receiving row without changing the value', async () => {
    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: 'billing', message: '' }))
    const tree = await renderScreen()
    const choices = findSubjectChoices(tree.root)

    await TestRenderer.act(async () => {
      focusHost(tree, choices[0]!)
      await Promise.resolve()
    })

    expect(findSubjectChoices(tree.root).map((choice) => (
      choice.props.accessibilityState as { checked: boolean }
    ).checked)).toEqual([false, true, false, false])
    expect(mocks.setItem.mock.calls.filter(([key]) => key !== 'orbit-ui-store')).toEqual([])
  })

  it('says that the email did not come when the profile did not load', async () => {
    mocks.profile = null
    mocks.profileFailed = true
    const tree = await renderScreen()
    mocks.profileFailed = false
    expect(findReplyEmail(tree.root)).toBeUndefined()
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert' && node.props.children === 'profile.support.accountError').length).toBe(1)
  })

  it('keeps the reply field locked while the profile loads', async () => {
    mocks.profile = null
    const tree = await renderScreen()
    expect(findReplyEmail(tree.root)!.props.disabled).toBe(true)
    expect(findReplyEmail(tree.root)!.findAll((node) => node.props.testID === 'skeleton-unit-fill').length).toBeGreaterThan(0)
    expect(findReplyEmail(tree.root)!.props.accessibilityHint)
      .toBe('profile.support.emailLockedReason')
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)
    expect(findSendButton(tree.root)!.props.accessibilityHint)
      .toBe('profile.support.sendNeedsProfile')
  })

  it('shows the required subject error beside the picker', async () => {
    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: null, message: 'Message' }))
    const tree = await renderScreen()
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })

    expect(
      tree.root.findAll((node) => node.props.children === 'profile.support.subjectRequired'),
    ).not.toHaveLength(0)
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('shows the required message error and focuses the message', async () => {
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })

    expect(
      tree.root.findAll((node) => node.props.children === 'profile.support.messageRequired'),
    ).not.toHaveLength(0)
    expect(mocks.focusInput).toHaveBeenCalledWith('profile.support.message')
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('keeps Send enabled as subject and message validity changes', async () => {
    const tree = await renderScreen()
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)
    expect(findSendButton(tree.root)!.props.accessibilityHint).toBe(
      'profile.support.sendIncomplete',
    )
    TestRenderer.act(() => tree.unmount())

    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: null, message: 'Message' }))
    const restored = await renderScreen()
    expect(findSendButton(restored.root)!.props.accessibilityHint).toBe(
      'profile.support.sendNeedsSubject',
    )
    await selectSubject(restored.root)
    expect(findSendButton(restored.root)!.props.disabled).toBe(false)
    expect(findSendButton(restored.root)!.props.accessibilityHint).toBeUndefined()

    await TestRenderer.act(async () => {
      ;(findInputByLabel(restored.root, 'profile.support.message')!.props.onChangeText as (value: string) => void)('   ')
      await Promise.resolve()
    })
    expect(findSendButton(restored.root)!.props.disabled).toBe(false)
    expect(findSendButton(restored.root)!.props.accessibilityHint).toBe(
      'profile.support.sendNeedsMessage',
    )
  })

  it('shows and attaches the installed Android version used by About', async () => {
    mocks.nativeVersion = '2.3.1'
    const tree = await renderScreen()
    expect(tree.root.findAll((node) => node.props.children === `profile.support.versionIncluded({"version":"${getAppVersion()}"})`)).not.toHaveLength(0)
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (value: string) => void)('Message')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(sentRequestBody().message).toBe(`Message\n\nOrbit ${getAppVersion()}`)
  })

  it('accepts the API message length boundary', async () => {
    const tree = await renderScreen()
    const message = 'm'.repeat(4987)
    expect(
      tree.root.findAll(
        (node) => node.props.children === 'profile.support.versionIncluded({"version":"1.1.4"})',
      ),
    ).not.toHaveLength(0)
    await selectSubject(tree.root)
    const messageInput = findInputByLabel(tree.root, 'profile.support.message')!
    expect(messageInput.props.maxLength).toBe(4987)
    await TestRenderer.act(async () => {
      ;(messageInput.props.onChangeText as (value: string) => void)(message)
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(sentRequestBody()).toMatchObject({
      subject: 'profile.support.subjects.problem.label',
      message: `${message}\n\nOrbit 1.1.4`,
    })
  })

  it('keeps an oversized restored draft and refuses to send it', async () => {
    await i18n.changeLanguage('en')
    const message = 'm'.repeat(5000)
    const overLimit = i18n.t('profile.support.messageOverLimit', { overage: 13 })
    const sendReason = i18n.t('profile.support.sendNeedsShorterMessage')
    mocks.translations.set('profile.support.messageOverLimit', overLimit)
    mocks.translations.set('profile.support.sendNeedsShorterMessage', sendReason)
    mocks.getItem.mockResolvedValue(JSON.stringify({ subject: 'problem', message }))

    const tree = await renderScreen()
    const messageInput = findInputByLabel(tree.root, 'profile.support.message')!
    expect(messageInput.props.value).toBe(message)
    expect(messageInput.props.maxLength).toBe(5000)
    expect(messageInput.props.accessibilityHint).toBe(`common.required ${overLimit}`)
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)
    expect(findSendButton(tree.root)!.props.accessibilityHint).toBe(sendReason)

    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('reserves no room and sends no suffix when the app version is absent', async () => {
    mocks.expoVersion = undefined
    const tree = await renderScreen()
    const message = 'm'.repeat(5000)
    expect(
      tree.root.findAll((node) =>
        typeof node.props.children === 'string'
        && node.props.children.startsWith('profile.support.versionIncluded'),
      ),
    ).toHaveLength(0)
    await selectSubject(tree.root)
    const messageInput = findInputByLabel(tree.root, 'profile.support.message')!
    expect(messageInput.props.maxLength).toBe(5000)
    await TestRenderer.act(async () => {
      ;(messageInput.props.onChangeText as (value: string) => void)(message)
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(sentRequestBody().message).toBe(message)
  })

  it('sends the loaded profile contact details after hydration', async () => {
    mocks.profile = null
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (value: string) => void)('Message')
      await Promise.resolve()
    })
    expect(findSendButton(tree.root)!.props.disabled).toBe(false)

    mocks.profile = { ...createMockProfile(), name: 'Profile User', email: 'profile@example.com' }
    await TestRenderer.act(async () => {
      tree.update(withFocusProvenance(<SupportScreen />))
      await Promise.resolve()
    })
    expect(tree.root.findAll((node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === 'profile@example.com')).not.toHaveLength(0)
    expect(findReplyEmail(tree.root)!.props.disabled).toBe(false)
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(sentRequestBody()).toMatchObject({ name: 'Profile User', email: 'profile@example.com' })
  })

  it('discards a corrupted draft', async () => {
    mocks.getItem.mockResolvedValue('{ not json')
    await renderScreen()
    expect(mocks.removeItem).toHaveBeenCalledWith('orbit-support-draft')
  })

  it('persists the picker selection and message on every change', async () => {
    const tree = await renderScreen()
    await selectSubject(tree.root)
    expect(mocks.setItem).toHaveBeenCalledWith(
      'orbit-support-draft',
      JSON.stringify({ subject: 'problem', message: '' }),
    )
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('Draft')
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('')
      await Promise.resolve()
    })
    expect(mocks.setItem).toHaveBeenLastCalledWith(
      'orbit-support-draft',
      JSON.stringify({ subject: 'problem', message: '' }),
    )
  })

  it('blocks sending while offline and surfaces the offline message', async () => {
    mocks.isOnline = false
    const tree = await renderScreen()
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(mocks.apiClient).not.toHaveBeenCalled()
    expect(
      tree.root.findAll((node) => node.props.children === 'profile.support.offlineReason'),
    ).not.toHaveLength(0)
    expect(findSendButton(tree.root)!.props.disabled).toBe(true)
    expect(findSendButton(tree.root)!.props.accessibilityHint).toBe(
      'profile.support.offlineReason',
    )
  })

  it('uses the truthful offline reason from the app i18n instance', async () => {
    await i18n.changeLanguage('pt-BR')
    expect(i18n.t('profile.support.offlineReason')).toBe(
      'Sem conexão. O que você escreveu fica guardado neste aparelho, então você pode enviar quando a conexão voltar.',
    )
    await i18n.changeLanguage('en')
  })

  it('sends the request, shows success, and clears the draft', async () => {
    const tree = await renderScreen()
    expect(mocks.announceForAccessibility).not.toHaveBeenCalled()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('Message body')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(mocks.removeItem).toHaveBeenCalledWith('orbit-support-draft')
    expect(
      tree.root.findAll((node) => node.props.children === 'profile.support.success').length,
    ).toBeGreaterThan(0)
    expect(
      tree.root.findAll(
        (node) => node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === 'profile.support.success' && typeof node.type === 'string',
      ),
    ).toHaveLength(1)
    expect(
      tree.root.findAll(
        (node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants'
          && node.props.children === 'profile.support.successHint({"email":"alex@example.com"})',
      ),
    ).toHaveLength(1)
    const done = tree.root.findAll((node) => node.type === Pressable && node.props.accessibilityRole === 'button' && node.findAll((child) => child.props.children === 'common.done').length > 0)[0]!
    await TestRenderer.act(async () => {
      ;(done.props.onPress as () => void)()
      await Promise.resolve()
    })
    expect(mocks.routerPush).not.toHaveBeenCalled()
    expect(mocks.goBack).toHaveBeenCalledWith('/profile')
    expect(mocks.announceForAccessibility).toHaveBeenCalledWith(
      'profile.support.success',
    )
  })

  it('shows the general server validation on the failure page without losing the draft', async () => {
    mocks.apiClient.mockRejectedValue({ errors: { Message: ['Message exceeds 123 characters'], Email: ['Server email failure'] } })
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('Message body')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(tree.root.findAll((node) => node.type === Text && String(node.props.children).includes('Server email failure'))).not.toHaveLength(0)
    expect(mocks.setItem).toHaveBeenLastCalledWith('orbit-support-draft', JSON.stringify({ subject: 'problem', message: 'Message body' }))
  })

  it('keeps a field-only server validation on the message field', async () => {
    mocks.apiClient.mockRejectedValue({ errors: { Message: ['Message exceeds 123 characters'] } })
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('Message body')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.accessibilityHint).toContain('Message exceeds 123 characters')
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.value).toBe('Message body')
  })

  it('surfaces a friendly error when the request fails', async () => {
    mocks.apiClient.mockRejectedValue(new Error('boom'))
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('Message body')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(
      tree.root.findAll((node) => node.props.children === 'profile.support.success'),
    ).toHaveLength(0)
    expect(mocks.announceForAccessibility).toHaveBeenCalledWith(
      'profile.support.failureTitle profile.support.failureBody',
    )
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(
      tree.root.findAll((node) => node.props.children === 'profile.help.failTitle'),
    ).not.toHaveLength(0)
    expect(
      tree.root.findAll(
        (node) => node.type === Text && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === 'profile.support.retry',
      ),
    ).toHaveLength(1)
    expect(mocks.setItem).toHaveBeenLastCalledWith(
      'orbit-support-draft',
      JSON.stringify({ subject: 'problem', message: 'Message body' }),
    )
  })

  it('shows loading and disables the controls while sending', async () => {
    let finishSend: (() => void) | undefined
    mocks.apiClient.mockImplementation(
      () => new Promise<void>((resolve) => { finishSend = resolve }),
    )
    const tree = await renderScreen()
    await selectSubject(tree.root)
    await TestRenderer.act(async () => {
      ;(findInputByLabel(tree.root, 'profile.support.message')!.props.onChangeText as (v: string) => void)('Message')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      ;(findSendButton(tree.root)!.props.onPress as () => void)()
      await Promise.resolve()
    })

    expect(
      (findSendButton(tree.root)!.props.accessibilityState as { busy?: boolean }).busy,
    ).toBe(true)
    const choices = findSubjectChoices(tree.root)
    expect(choices).toHaveLength(4)
    expect(
      choices.every((choice) =>
        (choice.props.accessibilityState as { disabled?: boolean }).disabled === true),
    ).toBe(true)
    expect(choices.every((choice) => choice.props.disabled === true)).toBe(true)
    expect(
      (choices[0]!.props.accessibilityState as { checked: boolean }).checked,
    ).toBe(true)
    expect(
      (choices[1]!.props.accessibilityState as { checked: boolean }).checked,
    ).toBe(false)
    expect(findInputByLabel(tree.root, 'profile.support.message')!.props.editable).toBe(false)
    await TestRenderer.act(async () => {
      finishSend?.()
      await Promise.resolve()
      await Promise.resolve()
    })
  })

  it('keeps the desk clear of the bottom edge', async () => {
    const tree = await renderScreen()
    const desk = tree.root.findAll((node) => node.props.testID === 'desk')[0]!
    expect(StyleSheet.flatten(desk.props.style as ViewStyle).paddingBottom).toBeGreaterThanOrEqual(28)
  })
})
