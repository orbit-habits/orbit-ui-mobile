import { createRequire } from 'node:module'
import React from 'react'
import { Animated, AppState, StyleSheet, TextInput } from 'react-native'
import { expect, it, onTestFinished, vi } from 'vitest'
import type * as WebViewShared from 'react-native-webview/lib/WebViewShared'
import type { ShouldStartLoadRequestEvent } from 'react-native-webview/lib/WebViewTypes'
import { addBreadcrumb, captureMessage } from '@sentry/react-native'
import { authTranslator } from '@orbit/shared/__tests__/auth-screen-fixtures'
import { TURNSTILE_CHALLENGE_HEIGHT, TURNSTILE_LOAD_DEADLINE_MS, TURNSTILE_RETRY_INTERVAL_MS } from '@orbit/shared/hooks/turnstile-token-core'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import { TurnstileWidget } from '@/components/auth/turnstile-widget'
import { toAnimatedEasing } from '@/lib/motion'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { __focusHost, __getFocusedNativeTag, __resetTestHostConfig, __setTouchMode } from '../../test-mocks/react-native'
import type appJson from '../../app.json'

const TestRenderer = require('react-test-renderer')
const createConfig = createRequire(import.meta.url)('../../app.config.js') as () => typeof appJson.expo
const variantConfig = vi.hoisted(() => ({ current: null as typeof appJson.expo | null }))
vi.mock('expo-constants', () => ({ default: { get expoConfig() { return variantConfig.current } } }))

const appLanguage = vi.hoisted(() => ({ value: 'pt-BR', translate: (key: string) => key }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => appLanguage.translate(key), i18n: { language: appLanguage.value } }),
}))
const reducedMotion = vi.hoisted(() => ({ value: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/motion')>(),
  usePrefersReducedMotion: () => reducedMotion.value,
}))
const appTheme = vi.hoisted<{ currentTheme: 'dark' | 'light' }>(() => ({ currentTheme: 'dark' }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: appTheme.currentTheme }),
}))
const bridgeMounts = vi.hoisted(() => ({ count: 0 }))
vi.mock('react-native-webview', () => ({
  WebView: (props: Record<string, unknown>) => {
    React.useEffect(() => { bridgeMounts.count += 1 }, [])
    return React.createElement('WebView', props)
  },
}))
const linking = vi.hoisted(() => ({ canOpenURL: vi.fn(() => Promise.resolve(true)), openURL: vi.fn(() => Promise.resolve(true)) }))
const webViewSharedSource: string = 'react-native-webview/src/WebViewShared'
vi.mock('react-native', async () => ({ ...(await import('../../test-mocks/react-native')), Linking: linking }))

it.each(['production', 'staging'])('loads the Turnstile bridge from the %s App Link origin', async (variant) => {
  vi.stubEnv('ORBIT_APP_VARIANT', variant)
  variantConfig.current = createConfig()
  onTestFinished(() => { vi.unstubAllEnvs(); variantConfig.current = null })
  vi.resetModules()
  const { TurnstileWidget: VariantWidget } = await import('@/components/auth/turnstile-widget')
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<VariantWidget siteKey="site key/+" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const bridge = new URL(renderer.root.findByType('WebView').props.source.uri)
  expect(bridge.origin).toBe(variantConfig.current.extra.router.origin)
  expect(bridge.pathname).toBe('/turnstile-bridge')
  expect(bridge.searchParams.get('siteKey')).toBe('site key/+')
  expect(bridge.searchParams.get('theme')).toBe('dark')
  expect(bridge.searchParams.get('language')).toBe('pt-BR')
})

it('passes WebView tokens to the login flow and reloads after consumption', async () => {
  const onToken = vi.fn()
  let renderer: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(
      React.createElement(TurnstileWidget, { siteKey: 'site-key', resetKey: 0, onToken }),
    )
    await Promise.resolve()
  })

  const first = renderer!.root.findByType('WebView')
  expect(first.props.accessibilityLabel).toBe('auth.turnstileLabel')
  expect(first.props.source.uri).toContain('/turnstile-bridge?siteKey=site-key')
  expect(first.props.source.uri).toContain('&theme=dark')
  expect(first.props.source.uri).toContain('&language=pt-BR')
  expect(first.props.containerStyle).toMatchObject({ width: '100%', height: 65, flex: 0 })
  expect(first.props.style).toMatchObject({ width: '100%', height: 65, flex: 0 })
  appTheme.currentTheme = 'light'
  await TestRenderer.act(async () => {
    renderer!.update(React.createElement(TurnstileWidget, { siteKey: 'site-key', resetKey: 0, onToken }))
    await Promise.resolve()
  })
  expect(renderer!.root.findByType('WebView').props.source.uri).toContain('&theme=light')
  appTheme.currentTheme = 'dark'
  await TestRenderer.act(async () => {
    first.props.onMessage({ nativeEvent: { data: JSON.stringify({ token: 'fresh-token' }) } })
    await Promise.resolve()
  })
  expect(onToken).toHaveBeenCalledWith('fresh-token')

  await TestRenderer.act(async () => {
    first.props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'solved' }) } })
    await Promise.resolve()
  })
  expect(StyleSheet.flatten(renderer!.root.findByProps({ testID: 'turnstile-challenge' }).props.style).height).toBe(0)
  expect(renderer!.root.findByType('WebView')).toBe(first)

  await TestRenderer.act(async () => {
    renderer!.update(React.createElement(TurnstileWidget, {
      siteKey: 'site-key', resetKey: 1, onToken,
    }))
    await Promise.resolve()
  })
  expect(renderer!.root.findByType('WebView')).not.toBe(first)
  expect(StyleSheet.flatten(renderer!.toJSON().props.style).position).not.toBe('absolute')
  expect(renderer!.root.findAllByType('Text').some((node: { props: { children: unknown } }) =>
    node.props.children === 'auth.turnstileLoading')).toBe(true)

  const second = renderer!.root.findByType('WebView')
  await TestRenderer.act(async () => {
    second.props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'expired', token: null }) } })
    await Promise.resolve()
  })
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(renderer!.root.findAllByProps({ accessibilityRole: 'alert' }).length).toBeGreaterThan(0)
  await TestRenderer.act(async () => {
    renderer!.root.findAllByProps({ accessibilityRole: 'button' })[0]!.props.onPress()
    await Promise.resolve()
  })
  expect(renderer!.root.findByType('WebView')).not.toBe(second)

  const third = renderer!.root.findByType('WebView')
  await TestRenderer.act(async () => {
    third.props.onMessage({ nativeEvent: { data: 'malformed-message' } })
    await Promise.resolve()
  })
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(renderer!.root.findAllByProps({ accessibilityRole: 'alert' }).length).toBeGreaterThan(0)
  expect(renderer!.root.findAllByType('WebView')).toHaveLength(0)
})

it('keeps the WebView mounted when the token callback changes', async () => {
  const firstToken = vi.fn()
  const nextToken = vi.fn()
  let renderer: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(
      React.createElement(TurnstileWidget, { siteKey: 'site-key', resetKey: 0, onToken: firstToken }),
    )
    await Promise.resolve()
  })
  const first = renderer!.root.findByType('WebView')
  await TestRenderer.act(async () => {
    renderer!.update(React.createElement(TurnstileWidget, {
      siteKey: 'site-key', resetKey: 0, onToken: nextToken,
    }))
    await Promise.resolve()
  })
  const current = renderer!.root.findByType('WebView')
  expect(current).toBe(first)
  await TestRenderer.act(async () => {
    current.props.onMessage({ nativeEvent: { data: JSON.stringify({ token: 'fresh-token' }) } })
    await Promise.resolve()
  })
  expect(nextToken).toHaveBeenCalledWith('fresh-token')
  expect(firstToken).not.toHaveBeenCalled()
})

it('loads the iOS challenge frames and keeps the top frame on the bridge without opening another app', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const webView = renderer.root.findByType('WebView').props
  const bridgeUrl: string = webView.source.uri
  const { createOnShouldStartLoadWithRequest, defaultOriginWhitelist } = await import(webViewSharedSource) as typeof WebViewShared
  const loadRequest = vi.fn()
  const decide = createOnShouldStartLoadWithRequest(loadRequest, webView.originWhitelist ?? defaultOriginWhitelist, webView.onShouldStartLoadWithRequest)
  const challengeFrame = 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0/rcv0/0/abc/0x4AAA/dark/fbE/new/normal/auto/'
  const requests = [
    { url: bridgeUrl, isTopFrame: true },
    { url: challengeFrame, isTopFrame: false },
    { url: 'about:srcdoc', isTopFrame: false },
    { url: 'about:blank', isTopFrame: false },
    { url: 'https://www.cloudflare.com/privacypolicy/', isTopFrame: true },
    { url: 'mailto:privacy@cloudflare.com', isTopFrame: true },
    { url: 'https://example.org/frame', isTopFrame: false },
  ]
  requests.forEach(({ url, isTopFrame }, lockIdentifier) => decide({ nativeEvent: {
    url, isTopFrame, mainDocumentURL: bridgeUrl, navigationType: 'other', lockIdentifier,
    title: '', loading: true, canGoBack: false, canGoForward: false,
  } } as ShouldStartLoadRequestEvent))
  expect(loadRequest.mock.calls).toEqual([
    [true, bridgeUrl, 0],
    [true, challengeFrame, 1],
    [true, 'about:srcdoc', 2],
    [true, 'about:blank', 3],
    [false, 'https://www.cloudflare.com/privacypolicy/', 4],
    [false, 'mailto:privacy@cloudflare.com', 5],
    [false, 'https://example.org/frame', 6],
  ])
  expect(linking.canOpenURL).not.toHaveBeenCalled()
  expect(linking.openURL).not.toHaveBeenCalled()
})

it('never scrolls the bridge inside its frame', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  expect(renderer.root.findByType('WebView').props).toMatchObject({ scrollEnabled: false, bounces: false, overScrollMode: 'never' })
})

it('names the challenge without making it one element, so screen readers reach the web content', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  await TestRenderer.act(async () => {
    renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'interactive' }) } })
    await Promise.resolve()
  })
  type Node = { type: unknown; props: Record<string, unknown>; parent: Node | null }
  const webView = renderer.root.findByType('WebView') as Node
  expect(webView.props.accessibilityLabel).toBe('auth.turnstileLabel')
  for (let node: Node | null = webView; node; node = node.parent) {
    expect(node.props.accessible).not.toBe(true)
    expect(node.props.importantForAccessibility).not.toBe('no-hide-descendants')
    expect(node.props.accessibilityElementsHidden).not.toBe(true)
  }
})

it('keeps one native root in every state, so a pass never moves the check into a root Android creates in that commit', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  const rootStates: unknown[] = []
  const record = () => rootStates.push(renderer.toJSON().props.collapsable)
  TestRenderer.act(() => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  record()
  await TestRenderer.act(() => Promise.resolve())
  record()
  for (const state of ['interactive', 'solved', 'expired', 'loading', 'failed']) {
    await TestRenderer.act(async () => {
      renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state }) } })
      await Promise.resolve()
    })
    record()
  }
  expect(rootStates).toEqual(Array(7).fill(false))
})

it('shows the loading sentence only while no challenge waits for the person, and shows the challenge only while it waits', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const webView = renderer.root.findByType('WebView')
  const loadingSentence = () => renderer.root.findAllByType('Text').some((node: { props: { children: unknown } }) =>
    node.props.children === 'auth.turnstileLoading')
  const challengeHostHeight = () => StyleSheet.flatten(renderer.root.findByProps({ testID: 'turnstile-challenge' }).props.style).height
  const send = (message: object) => TestRenderer.act(async () => {
    webView.props.onMessage({ nativeEvent: { data: JSON.stringify(message) } })
    await Promise.resolve()
  })

  expect(loadingSentence()).toBe(true)
  expect(challengeHostHeight()).toBe(0)

  await send({ state: 'interactive' })
  expect(loadingSentence()).toBe(false)
  expect(challengeHostHeight()).toBe(65)

  await send({ state: 'loading' })
  expect(loadingSentence()).toBe(true)
  expect(challengeHostHeight()).toBe(0)

  await send({ state: 'solved' })
  expect(loadingSentence()).toBe(false)
  expect(challengeHostHeight()).toBe(0)
})

function watchSlotTimings() {
  const runs: { config: Animated.TimingAnimationConfig; finish?: () => void }[] = []
  const spy = vi.spyOn(Animated, 'timing').mockImplementation((value, config) => {
    if (config.useNativeDriver) return { start: () => {}, stop: () => {}, reset: () => {} }
    const run: (typeof runs)[number] = { config }
    runs.push(run)
    return {
      start: (cb) => { run.finish = () => { (value as Animated.Value).setValue(config.toValue as number); cb?.({ finished: true }) } },
      stop: () => { run.finish = undefined },
      reset: () => {},
    }
  })
  onTestFinished(() => spy.mockRestore())
  return { runs, settle: () => TestRenderer.act(() => { for (const run of runs.splice(0)) run.finish?.() }) }
}

it('closes the slot and takes away the column gap when nothing shows, and opens it while something shows', async () => {
  const timings = watchSlotTimings()
  let renderer!: ReturnType<typeof TestRenderer.create>
  const slot = () => {
    const { marginTop, minHeight, height, maxHeight, overflow } = StyleSheet.flatten(renderer.toJSON().props.style)
    return { marginTop, minHeight, height, maxHeight, overflow }
  }
  TestRenderer.act(() => { renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />) })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const open = { marginTop: 0, minHeight: TURNSTILE_CHALLENGE_HEIGHT, height: undefined, maxHeight: undefined, overflow: undefined }
  const closed = { marginTop: -24, minHeight: undefined, height: 0, maxHeight: undefined, overflow: 'hidden' }
  expect(slot(), 'idle').toEqual(closed)
  await TestRenderer.act(() => Promise.resolve())
  timings.settle()
  expect(slot(), 'loading shows the wait skeleton').toEqual(open)
  const sendState = async (state: string) => {
    await TestRenderer.act(async () => {
      renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state }) } })
      await Promise.resolve()
    })
    timings.settle()
  }
  const challengeHeight = () => StyleSheet.flatten(renderer.root.findByProps({ testID: 'turnstile-challenge' }).props.style).height
  await sendState('interactive')
  expect({ slot: slot(), challenge: challengeHeight() }, 'interactive').toEqual({ slot: open, challenge: TURNSTILE_CHALLENGE_HEIGHT })
  await sendState('loading')
  expect(slot(), 'loading after the tap').toEqual(open)
  await sendState('solved')
  expect({ slot: slot(), challenge: challengeHeight() }, 'solved with no space and no gap').toEqual({ slot: closed, challenge: 0 })
  expect(renderer.root.findAllByProps({ testID: 'turnstile-wait' })).toHaveLength(0)
  await sendState('expired')
  expect(slot(), 'expired shows the message with Retry').toEqual(open)
  await sendState('failed')
  expect(slot(), 'failed shows the message with Retry').toEqual(open)
  expect(renderer.root.findAllByProps({ label: 'auth.turnstileRetry' }).length).toBeGreaterThan(0)
})

it('animates the slot between 0 and the measured open height with the shared base timing', async () => {
  const timings = watchSlotTimings()
  let renderer!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />) })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  await TestRenderer.act(() => Promise.resolve())
  expect(timings.runs.map(({ config }) => ({ toValue: config.toValue, duration: config.duration, useNativeDriver: config.useNativeDriver }))).toEqual([
    { toValue: TURNSTILE_CHALLENGE_HEIGHT, duration: motionDurations.base, useNativeDriver: false },
    { toValue: 0, duration: motionDurations.base, useNativeDriver: false },
  ])
  expect(timings.runs[0]!.config.easing?.(0.5)).toBeCloseTo(toAnimatedEasing(motionEasings.standard)(0.5))
  TestRenderer.act(() => renderer.root.findByProps({ testID: 'turnstile-content' }).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 92 } } }))
  expect(timings.runs.slice(-2).map(({ config }) => config.toValue)).toEqual([92, 0])
  timings.settle()
  expect(StyleSheet.flatten(renderer.toJSON().props.style)).toMatchObject({ minHeight: TURNSTILE_CHALLENGE_HEIGHT, marginTop: 0 })
  await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'solved' }) } }); await Promise.resolve() })
  expect(timings.runs.map(({ config }) => config.toValue)).toEqual([0, -24])
  timings.settle()
  expect(StyleSheet.flatten(renderer.toJSON().props.style)).toMatchObject({ height: 0, marginTop: -24, overflow: 'hidden' })
})

it('sets the open and closed slot values at once when reduced motion is on', async () => {
  reducedMotion.value = true
  const timing = vi.spyOn(Animated, 'timing')
  onTestFinished(() => { reducedMotion.value = false; timing.mockRestore() })
  let renderer!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />) })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  expect(StyleSheet.flatten(renderer.toJSON().props.style)).toMatchObject({ height: 0, marginTop: -24, overflow: 'hidden' })
  await TestRenderer.act(() => Promise.resolve())
  expect(StyleSheet.flatten(renderer.toJSON().props.style)).toMatchObject({ minHeight: TURNSTILE_CHALLENGE_HEIGHT, marginTop: 0 })
  await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'solved' }) } }); await Promise.resolve() })
  expect(StyleSheet.flatten(renderer.toJSON().props.style)).toMatchObject({ height: 0, marginTop: -24, overflow: 'hidden' })
  expect(timing).not.toHaveBeenCalled()
})

it('keeps the font-scale-2 failed state unclipped after the slot animation ends', async () => {
  appLanguage.translate = authTranslator('pt-BR')
  const timings = watchSlotTimings()
  onTestFinished(() => { appLanguage.translate = (key) => key })
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => { renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />); await Promise.resolve() })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'failed' }) } }); await Promise.resolve() })
  const measureAtScale2 = () => {
    const root = renderer.toJSON()
    const boxes = measureProfileRow({ ...root, props: { ...root.props, testID: 'turnstile-slot' } }, 320, 2).boxes
    const find = (id: string) => boxes.find((box) => box.testID === id)!
    return { slot: find('turnstile-slot'), content: find('turnstile-content'), message: find('turnstile-message') }
  }
  const before = measureAtScale2()
  expect(before.content.height).toBeGreaterThan(TURNSTILE_CHALLENGE_HEIGHT)
  TestRenderer.act(() => renderer.root.findByProps({ testID: 'turnstile-content' }).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: before.content.height } } }))
  expect(timings.runs.at(-2)!.config.toValue).toBe(before.content.height)
  timings.settle()
  const after = measureAtScale2()
  const { height, maxHeight, overflow } = StyleSheet.flatten(renderer.toJSON().props.style)
  expect({ height, maxHeight, overflow }).toEqual({ height: undefined, maxHeight: undefined, overflow: undefined })
  expect(after.slot.height).toBeGreaterThanOrEqual(after.message.height)
})

it('resizes a settled open slot at once with no clip or animation on failed and Retry, and closes from the settled height', async () => {
  const timings = watchSlotTimings()
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => { renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />); await Promise.resolve() })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  timings.settle()
  const slot = () => {
    const { minHeight, height, marginTop, overflow } = StyleSheet.flatten(renderer.toJSON().props.style)
    return { minHeight, height, marginTop, overflow }
  }
  const settledOpen = { minHeight: TURNSTILE_CHALLENGE_HEIGHT, height: undefined, marginTop: 0, overflow: undefined }
  await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'failed' }) } }); await Promise.resolve() })
  TestRenderer.act(() => renderer.root.findByProps({ testID: 'turnstile-content' }).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 120 } } }))
  expect(slot(), 'settled open failed layout > 65 has no fixed height or clip').toEqual(settledOpen)
  expect(timings.runs).toHaveLength(0)

  await TestRenderer.act(async () => { renderer.root.findByProps({ label: 'auth.turnstileRetry' }).props.onClick(); await Promise.resolve() })
  TestRenderer.act(() => renderer.root.findByProps({ testID: 'turnstile-content' }).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: TURNSTILE_CHALLENGE_HEIGHT } } }))
  expect(slot(), 'Retry back to 65 has no fixed height or clip').toEqual(settledOpen)
  expect(timings.runs).toHaveLength(0)

  await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'expired' }) } }); await Promise.resolve() })
  TestRenderer.act(() => renderer.root.findByProps({ testID: 'turnstile-content' }).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 120 } } }))
  await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'solved' }) } }); await Promise.resolve() })
  expect((slot().height as unknown as { value: number }).value, 'next close starts from the settled height').toBe(120)
  expect(timings.runs.map(({ config }) => config.toValue)).toEqual([0, -24])
})

it('keeps focus on the active field when the slot opens and closes', async () => {
  const timings = watchSlotTimings()
  const onBlur = vi.fn()
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => { renderer = TestRenderer.create(<><TextInput accessibilityLabel="Email" onBlur={onBlur} /><TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} /></>); await Promise.resolve() })
  onTestFinished(() => { TestRenderer.act(() => renderer.unmount()); __resetTestHostConfig() })
  const field = renderer.root.findByType('TextInput')
  __setTouchMode(false)
  TestRenderer.act(() => __focusHost(field.props.__nativeTag as number))
  timings.settle()
  for (const state of ['interactive', 'solved', 'failed'] as const) {
    await TestRenderer.act(async () => { renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state }) } }); await Promise.resolve() })
    expect(__getFocusedNativeTag()).toBe(field.props.__nativeTag)
    timings.settle()
    expect(__getFocusedNativeTag()).toBe(field.props.__nativeTag)
  }
  expect(onBlur).not.toHaveBeenCalled()
})

it('hides the clipped check from screen readers in every state but the challenge', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const read = () => {
    const { importantForAccessibility, accessibilityElementsHidden } = renderer.root.findByProps({ testID: 'turnstile-challenge' }).props
    return { importantForAccessibility, accessibilityElementsHidden }
  }
  const send = (state: string) => TestRenderer.act(async () => {
    renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state }) } })
    await Promise.resolve()
  })
  const hidden = { importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true }

  expect(read(), 'loading').toEqual(hidden)
  await send('interactive')
  expect(read(), 'interactive').toEqual({ importantForAccessibility: 'auto', accessibilityElementsHidden: false })
  await send('loading')
  expect(read(), 'loading after the tap').toEqual(hidden)
  await send('solved')
  expect(read(), 'solved').toEqual(hidden)
  await send('expired')
  expect(read(), 'expired').toEqual(hidden)
  await send('failed')
  expect(read(), 'failed').toEqual(hidden)
})

it('offers Retry when the bridge stops its own retries with failed, and Retry loads a fresh bridge', async () => {
  const onToken = vi.fn()
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={onToken} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const failedBridge = renderer.root.findByType('WebView')
  for (const message of [{ state: 'loading' }, { state: 'loading' }, { state: 'failed', token: null }]) {
    await TestRenderer.act(async () => {
      failedBridge.props.onMessage({ nativeEvent: { data: JSON.stringify(message) } })
      await Promise.resolve()
    })
  }

  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(renderer.root.findAllByProps({ accessibilityRole: 'alert' }).length).toBeGreaterThan(0)
  const retryButton = renderer.root.findByProps({ label: 'auth.turnstileRetry' })
  await TestRenderer.act(async () => {
    retryButton.props.onClick()
    await Promise.resolve()
  })
  expect(renderer.root.findByType('WebView')).not.toBe(failedBridge)
  expect(renderer.root.findAllByType('Text').some((node: { props: { children: unknown } }) =>
    node.props.children === 'auth.turnstileLoading')).toBe(true)
})

it('draws the wait as a skeleton in the box of the check, with its sentence kept, and never as text alone', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const webView = renderer.root.findByType('WebView')
  const send = (message: object) => TestRenderer.act(async () => {
    webView.props.onMessage({ nativeEvent: { data: JSON.stringify(message) } })
    await Promise.resolve()
  })
  const wait = renderer.root.findByProps({ testID: 'turnstile-wait' })
  expect(StyleSheet.flatten(wait.props.style).height).toBe(65)
  expect(wait.findAllByProps({ testID: 'skeleton-face' }).length).toBeGreaterThan(0)
  expect(wait.findAllByType('Text').some((node: { props: { children: unknown } }) => node.props.children === 'auth.turnstileLoading')).toBe(true)
  expect(renderer.root.findAllByType('ActivityIndicator')).toHaveLength(0)

  await send({ state: 'interactive' })
  expect(renderer.root.findAllByProps({ testID: 'turnstile-wait' })).toHaveLength(0)
  expect(StyleSheet.flatten(renderer.root.findByProps({ testID: 'turnstile-challenge' }).props.style).height).toBe(65)

  await send({ state: 'solved', token: 'fresh-token' })
  expect(renderer.root.findAllByProps({ testID: 'skeleton-face' })).toHaveLength(0)
})

it('tells the form each state of the check', async () => {
  let renderer!: ReturnType<typeof TestRenderer.create>
  const onStateChange = vi.fn()
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} onStateChange={onStateChange} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  for (const state of ['solved', 'failed']) {
    await TestRenderer.act(async () => {
      renderer.root.findByType('WebView').props.onMessage({ nativeEvent: { data: JSON.stringify({ state }) } })
      await Promise.resolve()
    })
  }
  expect(onStateChange.mock.calls.map(([state]) => state)).toEqual(['idle', 'loading', 'solved', 'failed'])
})

function shownSentences(renderer: ReturnType<typeof TestRenderer.create>) {
  return renderer.root.findAllByType('Text').map((node: { props: { children: unknown } }) => node.props.children)
}

type BridgeNode = { props: { source: { uri: string }; onError: (event: object) => void; onHttpError: (event: object) => void; onMessage: (event: object) => void } }

function bridges(renderer: ReturnType<typeof TestRenderer.create>): BridgeNode[] {
  return renderer.root.findAllByType('WebView')
}

function httpError(url: string, statusCode: number, description: string) {
  return { nativeEvent: { url, statusCode, description, title: '', loading: false, canGoBack: false, canGoForward: false, lockIdentifier: 0 } }
}

function loadError(url: string, code: number, description: string) {
  return { nativeEvent: { url, code, description, title: '', loading: false, canGoBack: false, canGoForward: false, lockIdentifier: 0 } }
}

const answerStatus = (status: number) => (bridge: BridgeNode) =>
  bridge.props.onHttpError(httpError(bridge.props.source.uri, status, 'Temporary'))
const failToLoad = (bridge: BridgeNode) => bridge.props.onError(loadError(bridge.props.source.uri, -6, 'net::ERR_CONNECTION_REFUSED'))

function sentTags() {
  return vi.mocked(captureMessage).mock.calls.map(([, context]) => {
    const { kind, status_code, code } = (context as { tags: { kind: string; status_code: number | null; code: string | null } }).tags
    return [kind, status_code ?? code]
  })
}

async function renderWithFakeClock(onToken = vi.fn(), resetKey = 0) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  onTestFinished(() => { vi.useRealTimers() })
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={resetKey} onToken={onToken} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  return renderer
}

const EXPECTED_BRIDGE_BACKOFF_MS = [2_000, 4_000, 8_000, 8_000, 8_000, 8_000]

it('keeps the loading state while a waking bridge host answers 503, loads the bridge again after 2, 4 and 8 s and then every 8 s, and shows the check the bridge then posts', async () => {
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  const loaded: BridgeNode[] = []
  for (const [load, delay] of EXPECTED_BRIDGE_BACKOFF_MS.entries()) {
    const [bridge] = bridges(renderer)
    expect(loaded, `a new WebView loads the bridge for load ${load}`).not.toContain(bridge)
    loaded.push(bridge!)
    TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridge!.props.source.uri, 503, 'Service Unavailable')))
    expect(onToken).toHaveBeenLastCalledWith(null)
    expect(shownSentences(renderer), `after the 503 of load ${load}`).toEqual(['auth.turnstileLoading'])
    expect(renderer.root.findAllByProps({ label: 'auth.turnstileRetry' })).toHaveLength(0)
    TestRenderer.act(() => { vi.advanceTimersByTime(delay - 1) })
    expect(bridges(renderer), `the next load waits for ${delay} ms`).toEqual([bridge])
    TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  }

  const [awake] = bridges(renderer)
  TestRenderer.act(() => awake!.props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'interactive' }) } }))
  expect(shownSentences(renderer)).toEqual([])
  expect(StyleSheet.flatten(renderer.root.findByProps({ testID: 'turnstile-challenge' }).props.style).height).toBe(65)
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS) })
  expect(bridges(renderer), 'the posted bridge ends the load deadline').toEqual([awake])
  expect(shownSentences(renderer)).toEqual([])
})

it('shows the failure only at the shared load deadline and removes the WebView, so a late bridge page cannot replace the failure', async () => {
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  let last!: BridgeNode
  for (let elapsed = 0; elapsed < TURNSTILE_LOAD_DEADLINE_MS; elapsed += TURNSTILE_RETRY_INTERVAL_MS) {
    expect(shownSentences(renderer), `at ${elapsed} ms`).toEqual(['auth.turnstileLoading'])
    last = bridges(renderer)[0]!
    TestRenderer.act(() => last.props.onError({ nativeEvent: { url: last.props.source.uri, code: -2, description: 'net::ERR_NAME_NOT_RESOLVED', title: '', loading: false, canGoBack: false, canGoForward: false, lockIdentifier: 0 } }))
    TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  }

  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(bridges(renderer), 'the failed state has no WebView left to post').toHaveLength(0)
  TestRenderer.act(() => { vi.runAllTimers() })
  expect(bridges(renderer), 'no load runs after the deadline').toHaveLength(0)

  TestRenderer.act(() => renderer.root.findByProps({ label: 'auth.turnstileRetry' }).props.onClick())
  const fresh = bridges(renderer)[0]!
  expect(fresh).not.toBe(last)
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer), 'a bridge that never answers after Retry keeps the loading state until the new deadline').toEqual(['auth.turnstileLoading'])
  expect(bridges(renderer)).toEqual([fresh])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer), 'Retry starts a new load deadline').toEqual(['auth.turnstileFailed'])
  expect(bridges(renderer)).toHaveLength(0)
})

it('loads one bridge under one load deadline when the form mounts the widget with a new reset key', async () => {
  bridgeMounts.count = 0
  const renderer = await renderWithFakeClock(vi.fn(), 1)
  await TestRenderer.act(async () => { await Promise.resolve() })
  expect(bridgeMounts.count, 'the mount loads one bridge').toBe(1)
  expect(bridges(renderer)).toHaveLength(1)
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(bridgeMounts.count).toBe(1)
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer), 'the mount starts one load deadline').toEqual(['auth.turnstileFailed'])
})

it('loads a fresh bridge under a new load deadline when the form asks for a new challenge after the load failed', async () => {
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  const [stalled] = bridges(renderer)
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(bridges(renderer)).toHaveLength(0)

  await TestRenderer.act(async () => {
    renderer.update(<TurnstileWidget siteKey="site-key" resetKey={1} onToken={onToken} />)
    await Promise.resolve()
  })
  const fresh = bridges(renderer)
  expect(fresh, 'the new challenge loads one bridge').toHaveLength(1)
  expect(fresh[0], 'the new challenge does not keep the stalled bridge').not.toBe(stalled)
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer), 'the new challenge starts a new load deadline').toEqual(['auth.turnstileFailed'])
})

function post(bridge: BridgeNode, message: object) {
  TestRenderer.act(() => bridge.props.onMessage({ nativeEvent: { data: JSON.stringify(message) } }))
}

it('keeps a bridge that runs its challenge again: each loading message starts the load deadline again, so a second run that ends after 60 s shows the check', async () => {
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  const [bridge] = bridges(renderer)
  const firstRunMs = 38_000
  TestRenderer.act(() => { vi.advanceTimersByTime(firstRunMs) })
  post(bridge!, { failure: { kind: 'challenge', code: '300010' } })
  post(bridge!, { state: 'loading' })
  post(bridge!, { token: null })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - firstRunMs) })
  expect(shownSentences(renderer), 'at 60 s after the mount the second run still has time').toEqual(['auth.turnstileLoading'])
  expect(bridges(renderer), 'the bridge that runs the challenge again stays').toEqual([bridge])
  expect(renderer.root.findAllByProps({ label: 'auth.turnstileRetry' })).toHaveLength(0)

  TestRenderer.act(() => { vi.advanceTimersByTime(2_000) })
  post(bridge!, { state: 'interactive' })
  expect(shownSentences(renderer)).toEqual([])
  expect(StyleSheet.flatten(renderer.root.findByProps({ testID: 'turnstile-challenge' }).props.style).height).toBe(TURNSTILE_CHALLENGE_HEIGHT)
})

it('shows the failure 60 s after the last loading message of a bridge that then gives no sign, and removes the WebView', async () => {
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  for (const delay of EXPECTED_BRIDGE_BACKOFF_MS) {
    const [bridge] = bridges(renderer)
    TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridge!.props.source.uri, 503, 'Service Unavailable')))
    TestRenderer.act(() => { vi.advanceTimersByTime(delay) })
  }

  const [awake] = bridges(renderer)
  post(awake!, { state: 'loading' })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer), 'the woken bridge has the full deadline from its loading message').toEqual(['auth.turnstileLoading'])
  expect(bridges(renderer)).toEqual([awake])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer), 'a bridge that gives no sign for 60 s fails').toEqual(['auth.turnstileFailed'])
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(bridges(renderer)).toHaveLength(0)
})

it('gives the check 60 s after the tap of the person, then shows the failure when the bridge gives no sign', async () => {
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { state: 'interactive' })
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer), 'a challenge that waits for the person has no deadline').toEqual([])
  post(bridge!, { state: 'loading' })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(bridges(renderer)).toHaveLength(0)
})

it('fails at once on a status that does not pass, and removes the WebView', async () => {
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridge!.props.source.uri, 404, 'Not Found')))
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(bridges(renderer)).toHaveLength(0)
  TestRenderer.act(() => { vi.runAllTimers() })
  expect(bridges(renderer)).toHaveLength(0)
})

it.each([
  ['a 429 answer', answerStatus(429), { statusCode: 429 }],
  ['a 502 answer', answerStatus(502), { statusCode: 502 }],
  ['a 503 answer', answerStatus(503), { statusCode: 503 }],
  ['a 504 answer', answerStatus(504), { statusCode: 504 }],
  ['a 521 answer', answerStatus(521), { statusCode: 521 }],
  ['a 522 answer', answerStatus(522), { statusCode: 522 }],
  ['a 524 answer', answerStatus(524), { statusCode: 524 }],
  ['a WebView load error', failToLoad, { code: '-6' }],
])('reports nothing when %s of the bridge host is followed by a bridge that loads', async (_case, fail, breadcrumbData) => {
  vi.mocked(captureMessage).mockClear()
  vi.mocked(addBreadcrumb).mockClear()
  const renderer = await renderWithFakeClock()
  const [asleep] = bridges(renderer)
  TestRenderer.act(() => fail(asleep!))
  expect({ calls: vi.mocked(captureMessage).mock.calls, sentences: shownSentences(renderer) }).toEqual({
    calls: [],
    sentences: ['auth.turnstileLoading'],
  })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  const [awake] = bridges(renderer)
  expect(awake).toBeDefined()
  expect(awake).not.toBe(asleep)
  post(awake!, { stage: 'script_started' })
  post(awake!, { stage: 'script_loaded' })
  post(awake!, { state: 'interactive' })
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual([])
  expect(vi.mocked(captureMessage).mock.calls, 'a retry that works sends no Sentry event, not at once and not at the deadline').toEqual([])
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb.data), 'the breadcrumb of the failure stays').toEqual([expect.objectContaining(breadcrumbData)])
})

it.each([
  ['429 answer', answerStatus(429), ['http', 429]],
  ['load error', failToLoad, ['load', '-6']],
])('reports the %s once, with the load deadline event, when every load of the bridge fails so until the deadline', async (_case, fail, held) => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  for (let elapsed = 0; elapsed < TURNSTILE_LOAD_DEADLINE_MS; elapsed += TURNSTILE_RETRY_INTERVAL_MS) {
    TestRenderer.act(() => fail(bridges(renderer)[0]!))
    expect(sentTags(), `no event after the failure at ${elapsed} ms`).toEqual([])
    TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  }
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(sentTags()).toEqual([held, ['bridge_deadline', null]])
})

it('reports each different temporary failure of one load once, at the deadline', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const failures = [answerStatus(503), failToLoad, answerStatus(429)]
  for (const fail of [...failures, ...failures]) {
    TestRenderer.act(() => fail(bridges(renderer)[0]!))
    TestRenderer.act(() => { vi.advanceTimersByTime(8_000) })
  }
  expect(sentTags()).toEqual([])
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 6 * 8_000) })
  expect(sentTags()).toEqual([['http', 503], ['load', '-6'], ['http', 429], ['bridge_deadline', null]])
})

it.each([
  ['a status that does not pass', answerStatus(404), ['http', 404]],
  ['a malformed bridge message', (bridge: BridgeNode) => bridge.props.onMessage({ nativeEvent: { data: 'malformed-message' } }), ['message', null]],
])('reports the held failures at once when %s ends the load, so Retry does not drop them', async (_case, end, last) => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  TestRenderer.act(() => answerStatus(429)(bridges(renderer)[0]!))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  post(bridges(renderer)[0]!, { failure: { kind: 'challenge', code: '300010' } })
  TestRenderer.act(() => end(bridges(renderer)[0]!))
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(sentTags()).toEqual([['http', 429], ['challenge', '300010'], last])
  TestRenderer.act(() => renderer.root.findByProps({ label: 'auth.turnstileRetry' }).props.onClick())
  expect(sentTags()).toHaveLength(3)
})

it.each([
  [503, 'Service Unavailable'],
  [521, 'Web Server Is Down'],
  [522, 'Connection Timed Out'],
  [524, 'A Timeout Occurred'],
])('reports the %i status once, with the load deadline event, when every load of the bridge answers it until the deadline', async (status, description) => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const bridgeUrl = bridges(renderer)[0]!.props.source.uri
  const host = new URL(bridgeUrl).hostname
  let elapsed = 0
  for (const delay of EXPECTED_BRIDGE_BACKOFF_MS) {
    TestRenderer.act(() => bridges(renderer)[0]!.props.onHttpError(httpError(bridgeUrl, status, description)))
    expect(vi.mocked(captureMessage).mock.calls, `no event after the ${status} at ${elapsed} ms`).toEqual([])
    TestRenderer.act(() => { vi.advanceTimersByTime(delay) })
    elapsed += delay
  }
  TestRenderer.act(() => bridges(renderer)[0]!.props.onHttpError(httpError(bridgeUrl, status, description)))
  expect(vi.mocked(captureMessage).mock.calls).toEqual([])
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - elapsed) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(bridges(renderer)).toHaveLength(0)
  expect(vi.mocked(captureMessage).mock.calls).toEqual([
    ['turnstile_load_failed', { level: 'warning', tags: { operation: 'turnstile_load', kind: 'http', host, status_code: status, code: null },
      extra: { description, elapsed_ms: TURNSTILE_LOAD_DEADLINE_MS }, fingerprint: ['turnstile_load_failed', 'http', String(status)] }],
    deadlineEvent('bridge_deadline', host, TURNSTILE_LOAD_DEADLINE_MS),
  ])
})

it('starts the 2 s backoff again after a sign from a bridge page, and after Retry', async () => {
  const renderer = await renderWithFakeClock()
  for (const delay of EXPECTED_BRIDGE_BACKOFF_MS.slice(0, 2)) {
    TestRenderer.act(() => bridges(renderer)[0]!.props.onHttpError(httpError('https://app.example/x', 503, 'Service Unavailable')))
    TestRenderer.act(() => { vi.advanceTimersByTime(delay) })
  }
  post(bridges(renderer)[0]!, { state: 'loading' })
  const [again] = bridges(renderer)
  TestRenderer.act(() => again!.props.onHttpError(httpError('https://app.example/x', 503, 'Service Unavailable')))
  TestRenderer.act(() => { vi.advanceTimersByTime(1_999) })
  expect(bridges(renderer), 'a sign resets the backoff to 2 s').toEqual([again])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(bridges(renderer)[0]).not.toBe(again)

  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  TestRenderer.act(() => renderer.root.findByProps({ label: 'auth.turnstileRetry' }).props.onClick())
  const [fresh] = bridges(renderer)
  TestRenderer.act(() => fresh!.props.onHttpError(httpError('https://app.example/x', 503, 'Service Unavailable')))
  TestRenderer.act(() => { vi.advanceTimersByTime(2_000) })
  expect(bridges(renderer)[0], 'Retry starts the backoff at 2 s').not.toBe(fresh)
})

it('keeps a bridge that posts while a new load waits, and a later load error starts a new load deadline', async () => {
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridge!.props.source.uri, 503, 'Service Unavailable')))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS - 1) })
  TestRenderer.act(() => bridge!.props.onMessage({ nativeEvent: { data: JSON.stringify({ state: 'interactive' }) } }))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS) })
  expect(bridges(renderer)).toEqual([bridge])
  expect(shownSentences(renderer)).toEqual([])

  TestRenderer.act(() => bridge!.props.onError({ nativeEvent: { url: bridge!.props.source.uri, code: -6, description: 'net::ERR_CONNECTION_REFUSED' } }))
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
})

it('leaves a Sentry breadcrumb for each main-frame load failure with the status or code, the description and the host only', async () => {
  vi.mocked(addBreadcrumb).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  const bridgeUrl = bridge!.props.source.uri
  expect(bridgeUrl).toContain('siteKey=site-key')
  TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridgeUrl, 503, 'Service Unavailable')))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  const [next] = bridges(renderer)
  // WHY: the iOS load error event carries the NSError domain, code and localizedDescription https://github.com/react-native-webview/react-native-webview/blob/v14.0.1/apple/RNCWebViewImpl.m#L1519-L1526
  TestRenderer.act(() => next!.props.onError({ nativeEvent: { url: bridgeUrl, domain: 'NSURLErrorDomain', code: -1009, description: 'The Internet connection appears to be offline.', title: '', loading: false, canGoBack: false, canGoForward: false, lockIdentifier: 0 } }))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  // WHY: the iOS HTTP error event carries the URL and the status code and no description https://github.com/react-native-webview/react-native-webview/blob/v14.0.1/apple/RNCWebViewImpl.m#L1462-L1471
  TestRenderer.act(() => bridges(renderer)[0]!.props.onHttpError({ nativeEvent: { url: bridgeUrl, statusCode: 429, title: '', loading: false, canGoBack: false, canGoForward: false, lockIdentifier: 0 } }))

  const host = new URL(bridgeUrl).hostname
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb)).toEqual([
    { category: 'auth.turnstile', level: 'warning', message: 'Human check bridge HTTP error', data: { statusCode: 503, code: undefined, description: 'Service Unavailable', host } },
    { category: 'auth.turnstile', level: 'warning', message: 'Human check bridge load error', data: { statusCode: undefined, code: '-1009', description: 'The Internet connection appears to be offline.', host } },
    { category: 'auth.turnstile', level: 'warning', message: 'Human check bridge HTTP error', data: { statusCode: 429, code: undefined, description: undefined, host } },
  ])
  expect(JSON.stringify(vi.mocked(addBreadcrumb).mock.calls)).not.toMatch(/site-key|siteKey|turnstile-bridge/)
})

it('sends one Sentry event for each different load failure, with the kind, the status or code, the host and the time, and never the site key, the token or the query', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const bridgeUrl = bridges(renderer)[0]!.props.source.uri
  const host = new URL(bridgeUrl).hostname
  for (let load = 0; load < 3; load += 1) {
    const [bridge] = bridges(renderer)
    TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridgeUrl, 429, 'Too Many Requests')))
    TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  }
  const [awake] = bridges(renderer)
  TestRenderer.act(() => { vi.advanceTimersByTime(30_000) })
  post(awake!, { failure: { kind: 'challenge', code: '300010' } })
  post(awake!, { state: 'loading', token: 'secret-token' })
  post(awake!, { failure: { kind: 'challenge', code: 'https://example.org/?token=secret-token' } })
  post(awake!, { failure: { kind: 'made-up', code: '1' } })
  post(awake!, { failure: { kind: 'run_deadline' } })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])

  const event = (kind: string, eventHost: string, status_code: number | null, code: string | null, description: string | null, elapsed_ms: number) =>
    ['turnstile_load_failed', { level: 'warning', tags: { operation: 'turnstile_load', kind, host: eventHost, status_code, code },
      extra: { description, elapsed_ms }, fingerprint: ['turnstile_load_failed', kind, String(status_code ?? code ?? '')] }]
  expect(vi.mocked(captureMessage).mock.calls).toEqual([
    event('challenge', 'challenges.cloudflare.com', null, '300010', null, 96_000),
    event('challenge', 'challenges.cloudflare.com', null, null, null, 96_000),
    event('bridge_deadline', host, null, null, null, 96_000),
  ])
  expect(JSON.stringify(vi.mocked(captureMessage).mock.calls)).not.toMatch(/site-key|siteKey|turnstile-bridge|secret-token|example\.org/)
})

const deadlineEvent = (kind: string, eventHost: string, elapsed_ms: number) =>
  ['turnstile_load_failed', { level: 'warning', tags: { operation: 'turnstile_load', kind, host: eventHost, status_code: null, code: null },
    extra: { description: null, elapsed_ms }, fingerprint: ['turnstile_load_failed', kind, ''] }]

it.each([
  ['a bridge page that posts no stage (an earlier web release, or a page that never ran)', [], 'bridge_deadline', 'bridge'],
  ['a Cloudflare script that starts and never loads', ['script_started'], 'script_deadline', 'challenges.cloudflare.com'],
  ['a run that gives no sign after the script loads', ['script_started', 'script_loaded'], 'run_deadline', 'challenges.cloudflare.com'],
])('names the app deadline from the last bridge stage, as the web widget does, for %s', async (_case, stages, kind, eventHost) => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  const bridgeHost = new URL(bridge!.props.source.uri).hostname
  for (const stage of stages) post(bridge!, { stage })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(bridges(renderer)).toHaveLength(0)
  expect(vi.mocked(captureMessage).mock.calls).toEqual([
    deadlineEvent(kind, eventHost === 'bridge' ? bridgeHost : eventHost, TURNSTILE_LOAD_DEADLINE_MS),
  ])
})

it('starts the app deadline again at each bridge stage, so the run has its own 60 s after a slow script load, as on web', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { stage: 'script_started' })
  TestRenderer.act(() => { vi.advanceTimersByTime(50_000) })
  post(bridge!, { stage: 'script_loaded' })
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer), 'the run keeps its 60 s from the script load').toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(vi.mocked(captureMessage).mock.calls).toEqual([deadlineEvent('run_deadline', 'challenges.cloudflare.com', 50_000 + TURNSTILE_LOAD_DEADLINE_MS)])
})

it('forgets the stage of a bridge page when a new page loads, and never starts a deadline from a stage while the challenge waits for the person', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [first] = bridges(renderer)
  const bridgeHost = new URL(first!.props.source.uri).hostname
  post(first!, { stage: 'script_loaded' })
  TestRenderer.act(() => first!.props.onHttpError(httpError(first!.props.source.uri, 503, 'Service Unavailable')))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  const [second] = bridges(renderer)
  expect(second).not.toBe(first)
  post(second!, { state: 'interactive' })
  post(second!, { stage: 'script_loaded' })
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer), 'a stage does not start a deadline under a challenge that waits for the person').toEqual([])

  TestRenderer.act(() => second!.props.onHttpError(httpError(second!.props.source.uri, 503, 'Service Unavailable')))
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  expect(bridges(renderer)[0]).not.toBe(second)
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - TURNSTILE_RETRY_INTERVAL_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(vi.mocked(captureMessage).mock.calls.at(-1), 'the stage of the earlier page does not name the deadline of a page that posts none')
    .toEqual(deadlineEvent('bridge_deadline', bridgeHost, TURNSTILE_RETRY_INTERVAL_MS + 4 * TURNSTILE_LOAD_DEADLINE_MS))
})

it('reports a Cloudflare script that fails at once as one script event and one script deadline event with the Cloudflare host, and no app deadline', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { stage: 'script_started' })
  for (let elapsed = 0; elapsed + TURNSTILE_RETRY_INTERVAL_MS < TURNSTILE_LOAD_DEADLINE_MS; elapsed += TURNSTILE_RETRY_INTERVAL_MS) {
    post(bridge!, { failure: { kind: 'script' } })
    post(bridge!, { state: 'loading' })
    post(bridge!, { token: null })
    TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_RETRY_INTERVAL_MS) })
  }
  post(bridge!, { failure: { kind: 'script_deadline' } })
  post(bridge!, { state: 'failed' })
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(vi.mocked(captureMessage).mock.calls).toEqual([
    deadlineEvent('script', 'challenges.cloudflare.com', TURNSTILE_LOAD_DEADLINE_MS - TURNSTILE_RETRY_INTERVAL_MS),
    deadlineEvent('script_deadline', 'challenges.cloudflare.com', TURNSTILE_LOAD_DEADLINE_MS - TURNSTILE_RETRY_INTERVAL_MS),
  ])
})

it('sends no Sentry event for a script or challenge failure that the bridge then passes, and one event for each failure when the bridge then fails', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { failure: { kind: 'script' } })
  post(bridge!, { failure: { kind: 'challenge', code: '300010' } })
  post(bridge!, { state: 'loading' })
  post(bridge!, { state: 'solved', token: 'passed-token' })
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(vi.mocked(captureMessage).mock.calls, 'a pass drops the held failures').toEqual([])
})

it('reports the held bridge failures and the held load failures when the widget unmounts before the load ends', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  TestRenderer.act(() => answerStatus(503)(bridge!))
  TestRenderer.act(() => failToLoad(bridge!))
  TestRenderer.act(() => answerStatus(429)(bridge!))
  post(bridges(renderer)[0]!, { failure: { kind: 'script' } })
  expect(sentTags()).toEqual([])
  TestRenderer.act(() => renderer.unmount())
  expect(sentTags()).toEqual([['http', 503], ['load', '-6'], ['http', 429], ['script', null]])
})

it('drops the held script failure when the bridge posts that the script loaded, as the web widget does, and keeps the challenge failures', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { failure: { kind: 'script' } })
  post(bridge!, { state: 'loading' })
  post(bridge!, { stage: 'script_loaded' })
  post(bridge!, { failure: { kind: 'challenge', code: '110200' } })
  post(bridge!, { state: 'failed' })
  expect(vi.mocked(captureMessage).mock.calls.map(([, context]) => (context as { tags: { kind: string } }).tags.kind)).toEqual(['challenge'])
})

it('sends no event for a script failure that the next script load passed when the widget unmounts after the script loaded', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { failure: { kind: 'script' } })
  post(bridge!, { stage: 'script_loaded' })
  TestRenderer.act(() => renderer.unmount())
  expect(vi.mocked(captureMessage).mock.calls).toEqual([])
})

it('reports the held bridge failures when the bridge posts failed', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { failure: { kind: 'challenge', code: '300010' } })
  post(bridge!, { state: 'loading' })
  expect(vi.mocked(captureMessage).mock.calls, 'a challenge that runs again waits for the result').toEqual([])
  post(bridge!, { failure: { kind: 'challenge', code: '110200' } })
  post(bridge!, { state: 'failed' })
  expect(vi.mocked(captureMessage).mock.calls.map(([, context]) => (context as { tags: { code: string } }).tags.code)).toEqual(['300010', '110200'])
})

it('reports a failure again after Retry, because Retry starts a new load', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  TestRenderer.act(() => bridge!.props.onHttpError(httpError(bridge!.props.source.uri, 404, 'Not Found')))
  TestRenderer.act(() => renderer.root.findByProps({ label: 'auth.turnstileRetry' }).props.onClick())
  const [fresh] = bridges(renderer)
  TestRenderer.act(() => fresh!.props.onHttpError(httpError(fresh!.props.source.uri, 404, 'Not Found')))
  expect(vi.mocked(captureMessage).mock.calls.map(([, context]) => (context as { tags: { status_code: number } }).tags.status_code)).toEqual([404, 404])
})

it('reports a malformed bridge message as a load failure', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  TestRenderer.act(() => bridges(renderer)[0]!.props.onMessage({ nativeEvent: { data: 'malformed-message' } }))
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(vi.mocked(captureMessage).mock.calls.map(([, context]) => (context as { tags: { kind: string } }).tags.kind)).toEqual(['message'])
  expect(JSON.stringify(vi.mocked(captureMessage).mock.calls)).not.toContain('malformed-message')
})

type AppStateName = 'active' | 'background' | 'inactive'

function watchAppState(initial: AppStateName = 'active') {
  const listeners = new Set<(state: AppStateName) => void>()
  const original = AppState.currentState
  AppState.currentState = initial
  const spy = vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.add(listener)
    return { remove: () => { listeners.delete(listener) } }
  })
  onTestFinished(() => { spy.mockRestore(); AppState.currentState = original })
  return {
    listeners,
    move: (next: AppStateName) => TestRenderer.act(() => {
      AppState.currentState = next
      for (const listener of [...listeners]) listener(next)
    }),
  }
}

it('stops the load deadline while the app is in the background and gives the bridge the full 60 s again on return, so a paused WebView reports no failure', async () => {
  vi.mocked(captureMessage).mockClear()
  const app = watchAppState()
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  TestRenderer.act(() => { vi.advanceTimersByTime(20_000) })
  app.move('background')
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer), 'the deadline does not run in the background').toEqual(['auth.turnstileLoading'])
  expect(vi.mocked(captureMessage)).not.toHaveBeenCalled()
  expect(onToken).not.toHaveBeenCalled()
  expect(bridges(renderer)).toHaveLength(1)

  app.move('active')
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 1) })
  expect(shownSentences(renderer), 'the return starts the deadline again').toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer), 'a deadline that passes in front still fails').toEqual(['auth.turnstileFailed'])
  expect(vi.mocked(captureMessage)).toHaveBeenCalledTimes(1)
  expect(vi.mocked(captureMessage).mock.calls[0]![1]).toMatchObject({ tags: { kind: 'bridge_deadline' } })
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(bridges(renderer)).toHaveLength(0)
})

it('stops the load deadline when the app is inactive, as iOS reports a covered app', async () => {
  const app = watchAppState()
  const renderer = await renderWithFakeClock()
  app.move('inactive')
  TestRenderer.act(() => { vi.advanceTimersByTime(2 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
})

it('starts no deadline for a widget that mounts in the background, and starts it when the app returns', async () => {
  vi.mocked(captureMessage).mockClear()
  const app = watchAppState('background')
  const renderer = await renderWithFakeClock()
  TestRenderer.act(() => { vi.advanceTimersByTime(2 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  app.move('active')
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
})

it('starts no deadline on return when the load already ended, so a challenge that waits for the person never fails', async () => {
  vi.mocked(captureMessage).mockClear()
  const app = watchAppState()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  app.move('background')
  post(bridge!, { state: 'interactive' })
  app.move('active')
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(shownSentences(renderer)).toEqual([])
  expect(vi.mocked(captureMessage)).not.toHaveBeenCalled()
})

it.each([
  ['solved', []],
  ['failed', [['turnstile_load_failed', {
    level: 'warning',
    tags: { operation: 'turnstile_load', kind: 'challenge', host: 'challenges.cloudflare.com', status_code: null, code: '600010' },
    extra: { description: null, elapsed_ms: 48_800 },
    fingerprint: ['turnstile_load_failed', 'challenge', '600010'],
  }]]],
] as const)('holds a 600010 challenge failure that comes after the return from the Google browser, and the check that then ends %s sends %j', async (end, events) => {
  vi.mocked(addBreadcrumb).mockClear()
  vi.mocked(captureMessage).mockClear()
  const app = watchAppState()
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  const [bridge] = bridges(renderer)
  post(bridge!, { state: 'loading' })
  app.move('background')
  TestRenderer.act(() => { vi.advanceTimersByTime(48_000) })
  app.move('active')
  TestRenderer.act(() => { vi.advanceTimersByTime(800) })
  post(bridge!, { failure: { kind: 'challenge', code: '600010' } })
  post(bridge!, { state: 'loading' })
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb)).toEqual([{
    category: 'auth.turnstile', level: 'warning', message: 'Human check challenge error',
    data: { statusCode: undefined, code: '600010', description: undefined, host: 'challenges.cloudflare.com' },
  }])
  expect(vi.mocked(captureMessage).mock.calls, 'the bridge runs the check again, so the first miss waits for the result').toEqual([])
  post(bridge!, end === 'solved' ? { state: 'solved', token: 'passed-token' } : { state: 'failed' })
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(vi.mocked(captureMessage).mock.calls).toEqual(events)
  expect(shownSentences(renderer)).toEqual(end === 'solved' ? [] : ['auth.turnstileFailed'])
  if (end === 'solved') expect(onToken).toHaveBeenLastCalledWith('passed-token')
})

it('stops listening to the app state when the widget unmounts', async () => {
  const app = watchAppState()
  const renderer = await renderWithFakeClock()
  expect(app.listeners.size).toBe(1)
  TestRenderer.act(() => renderer.unmount())
  expect(app.listeners.size).toBe(0)
})

it('counts a freeze of the JS thread as two seconds of the load deadline, so a device that sleeps with the app in front shows no failure when it wakes', async () => {
  vi.mocked(captureMessage).mockClear()
  watchAppState()
  const renderer = await renderWithFakeClock()
  TestRenderer.act(() => { vi.advanceTimersByTime(20_000) })
  vi.setSystemTime(Date.now() + 941_000)
  TestRenderer.act(() => { vi.advanceTimersByTime(1000) })
  TestRenderer.act(() => { vi.advanceTimersByTime(37_000) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  expect(vi.mocked(captureMessage)).not.toHaveBeenCalled()
  TestRenderer.act(() => { vi.advanceTimersByTime(1000) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
})

it('leaves one breadcrumb with only the host when onShouldStartLoadWithRequest blocks a frame, and none for allowed frames', async () => {
  vi.mocked(addBreadcrumb).mockClear()
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
    await Promise.resolve()
  })
  onTestFinished(() => TestRenderer.act(() => renderer.unmount()))
  const webView = renderer.root.findByType('WebView').props as {
    source: { uri: string }
    onShouldStartLoadWithRequest: (request: { url: string; isTopFrame?: boolean }) => boolean
  }
  expect(webView.onShouldStartLoadWithRequest({ url: webView.source.uri, isTopFrame: true })).toBe(true)
  expect(webView.onShouldStartLoadWithRequest({ url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/frame', isTopFrame: false })).toBe(true)
  expect(webView.onShouldStartLoadWithRequest({ url: 'about:srcdoc', isTopFrame: false })).toBe(true)
  expect(webView.onShouldStartLoadWithRequest({ url: 'about:blank', isTopFrame: false })).toBe(true)
  expect(addBreadcrumb).not.toHaveBeenCalled()

  expect(webView.onShouldStartLoadWithRequest({ url: 'https://example.org/path?token=x&siteKey=site-key', isTopFrame: false })).toBe(false)
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb)).toEqual([{
    category: 'auth.turnstile', level: 'info', message: 'Human check frame blocked', data: { host: 'example.org' },
  }])
  expect(JSON.stringify(vi.mocked(addBreadcrumb).mock.calls)).not.toMatch(/path|token|site-key|siteKey/)
})

it('fails at once and sends one unsupported event when the bridge posts unsupported, without waiting 60 s', async () => {
  vi.mocked(addBreadcrumb).mockClear()
  vi.mocked(captureMessage).mockClear()
  const onToken = vi.fn()
  const renderer = await renderWithFakeClock(onToken)
  const [bridge] = bridges(renderer)
  post(bridge!, { stage: 'script_started' })
  post(bridge!, { stage: 'script_loaded' })
  TestRenderer.act(() => { vi.advanceTimersByTime(5_000) })
  post(bridge!, { failure: { kind: 'unsupported', code: '999' } })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  const retryButton = renderer.root.findByProps({ label: 'auth.turnstileRetry' })
  expect(bridges(renderer)).toHaveLength(0)
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(vi.mocked(captureMessage).mock.calls).toEqual([deadlineEvent('unsupported', 'challenges.cloudflare.com', 5_000)])
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb)).toEqual([{
    category: 'auth.turnstile', level: 'warning', message: 'Human check browser unsupported',
    data: { statusCode: undefined, code: undefined, description: undefined, host: 'challenges.cloudflare.com' },
  }])
  TestRenderer.act(() => { vi.advanceTimersByTime(3 * TURNSTILE_LOAD_DEADLINE_MS) })
  expect(vi.mocked(captureMessage)).toHaveBeenCalledTimes(1)
  TestRenderer.act(() => retryButton.props.onClick())
  expect(bridges(renderer)).toHaveLength(1)
})

it('leaves one breadcrumb when the bridge posts timeout, with no event, no state change and no deadline restart', async () => {
  vi.mocked(addBreadcrumb).mockClear()
  vi.mocked(captureMessage).mockClear()
  const renderer = await renderWithFakeClock()
  const [bridge] = bridges(renderer)
  post(bridge!, { stage: 'script_started' })
  post(bridge!, { stage: 'script_loaded' })
  TestRenderer.act(() => { vi.advanceTimersByTime(20_000) })
  post(bridge!, { timeout: true })
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb)).toEqual([{
    category: 'auth.turnstile', level: 'info', message: 'Human check challenge timeout', data: { host: 'challenges.cloudflare.com' },
  }])
  expect(vi.mocked(captureMessage)).not.toHaveBeenCalled()
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(TURNSTILE_LOAD_DEADLINE_MS - 20_000 - 1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileLoading'])
  TestRenderer.act(() => { vi.advanceTimersByTime(1) })
  expect(shownSentences(renderer)).toEqual(['auth.turnstileFailed'])
  expect(vi.mocked(captureMessage).mock.calls).toEqual([deadlineEvent('run_deadline', 'challenges.cloudflare.com', TURNSTILE_LOAD_DEADLINE_MS)])
})
