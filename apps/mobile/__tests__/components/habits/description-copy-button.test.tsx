import { controlStyle } from '@/__tests__/support/press-feedback'
import React from 'react'
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DescriptionCopyButton } from '@/components/habits/description-copy-button'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { AccessibilityInfo } from 'react-native'
import { expectCopyStateIcon } from '@/__tests__/support/copy-state-icon'

const motionState = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => motionState.reduced }))
const clipboard = vi.hoisted(() => ({ setStringAsync: vi.fn().mockResolvedValue(true), getStringAsync: vi.fn() }))
vi.mock('expo-clipboard', () => ({ ...clipboard }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
let tree: ReactTestRenderer
const description = '  **Original**\n\n' + 'A complete note. '.repeat(100)
const button = () => tree.root.findAll((node) => node.type === Pressable)[0]!
const press = () => {
  const onPress = button().props.onPress
  if (typeof onPress !== 'function') throw new Error('Copy action is unavailable')
  onPress()
}
const feedback = () => tree.root.findAll((node) => node.props.accessibilityLiveRegion === 'polite')[0]!
async function mount(text = description) {
  await act(() => { tree = create(<DescriptionCopyButton description={text} />) })
}
beforeEach(() => {
  clipboard.setStringAsync.mockReset()
  clipboard.getStringAsync.mockReset().mockResolvedValue(description)
  motionState.reduced = false
})
afterEach(async () => { await act(() => { tree.update(<></>) }) })

describe('description copy action', () => {
  function paint(pressed: boolean) {
    return controlStyle(button(), pressed)
  }

  it('keeps the pressed well distinct from its opaque resting fill', async () => {
    await mount()
    const resting = paint(false)
    await act(() => { (button().props.onPressIn as (() => void) | undefined)?.() })
    const pressed = paint(true)
    const tokens = createTokensV2('orange', 'dark')
    expect(contrastOnSurface(String(resting.backgroundColor), [tokens.bg, String(pressed.backgroundColor)])).toBeGreaterThanOrEqual(1.25)
    expect(contrastOnSurface(tokens.fg2, [tokens.bg, String(pressed.backgroundColor)])).toBeGreaterThanOrEqual(4.5)
  })

  it.each([false, true])('presses through MotionPressable on the shared press timing (reduced motion %s)', async (reducedMotion) => {
    motionState.reduced = reducedMotion
    await mount()
    expect(paint(false)).toMatchObject({ transform: [{ scale: 1 }] })
    await act(() => { (button().props.onPressIn as (() => void) | undefined)?.() })
    expect(paint(true)).toMatchObject({ backgroundColor: createTokensV2('purple', 'dark').bgElevHover, transform: [{ scale: reducedMotion ? 1 : 0.96 }] })
    await act(() => { (button().props.onPressOut as (() => void) | undefined)?.() })
    expect(paint(false)).toMatchObject({ backgroundColor: createTokensV2('purple', 'dark').bgElev, transform: [{ scale: 1 }] })
  })

  it('copies the full original text and verifies it before announcing success', async () => {
    await mount()
    expect(feedback().props.children).toBe('')
    await act(async () => { press(); await Promise.resolve() })
    expect(clipboard.setStringAsync).toHaveBeenCalledWith(description)
    expect(clipboard.getStringAsync).toHaveBeenCalledTimes(1)
    expect(feedback().props.children).toBe('habits.detail.descriptionCopied')
    expect(tree.root.findAll((node) => node.type === Text && node.props.accessibilityLiveRegion === 'polite')).toHaveLength(1)
    expect(StyleSheet.flatten(feedback().props.style)).toMatchObject({ position: 'absolute', width: 1, height: 1, overflow: 'hidden', color: 'transparent' })
  })

  it.each([false, true])('swaps the copy icon through CopyStateIcon on the shared fast duration (reduced motion %s)', async (reducedMotion) => {
    motionState.reduced = reducedMotion
    await mount()
    const glyph = { reducedMotion, color: createTokensV2('purple', 'dark').fg2, strokeWidth: 1.5 }
    expectCopyStateIcon(button(), { copied: false, ...glyph })
    await act(async () => { press(); await Promise.resolve() })
    expect(feedback().props.children).toBe('habits.detail.descriptionCopied')
    expectCopyStateIcon(button(), { copied: true, ...glyph })
  })

  it.each(['throw', 'rejection', 'mismatch'])('surfaces %s without claiming success and allows retry', async (failure) => {
    if (failure === 'throw') clipboard.setStringAsync.mockImplementation(() => { throw new Error('denied') })
    else if (failure === 'rejection') clipboard.getStringAsync.mockRejectedValue(new Error('denied'))
    else clipboard.getStringAsync.mockResolvedValue('Previous clipboard text')
    await mount()
    await act(async () => { press(); await Promise.resolve() })
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
    expect(feedback().props.children).toBe('habits.detail.copyFailed')
    expect(StyleSheet.flatten(feedback().props.style)).not.toMatchObject({ position: 'absolute' })
    clipboard.setStringAsync.mockReset()
    clipboard.getStringAsync.mockResolvedValue(description)
    await act(async () => { press(); await Promise.resolve() })
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
    expect(feedback().props.children).toBe('habits.detail.descriptionCopied')
  })

  it('disables empty descriptions and blocks their handler', async () => {
    await mount(' \n ')
    expect(button().props.disabled).toBe(true)
    expect(button().props.accessibilityState).toMatchObject({ disabled: true })
    await act(async () => { press(); await Promise.resolve() })
    expect(clipboard.setStringAsync).not.toHaveBeenCalled()
  })

  it('disables repeat activation until verification finishes', async () => {
    let finish!: (text: string) => void
    clipboard.getStringAsync.mockReturnValue(new Promise<string>((resolve) => { finish = resolve }))
    await mount()
    await act(async () => { press(); await Promise.resolve() })
    expect(button().props.disabled).toBe(true)
    expect(button().props.accessibilityState).toMatchObject({ busy: true })
    await act(async () => { press(); await Promise.resolve() })
    expect(clipboard.setStringAsync).toHaveBeenCalledTimes(1)
    expect(feedback().props.children).toBe('')
    await act(async () => { finish(description); await Promise.resolve() })
    expect(button().props.disabled).toBe(false)
    expect(feedback().props.children).toBe('habits.detail.descriptionCopied')
  })

  it.each(['description', 'account'])('clears completed and late copy status when the %s changes', async (change) => {
    await mount()
    await act(async () => { press(); await Promise.resolve() })
    expect(feedback().props.children).toBe('habits.detail.descriptionCopied')
    if (change === 'description') await act(() => { tree.update(<DescriptionCopyButton description="Replacement" />) })
    else await act(() => { advanceAccountGeneration() })
    expect(feedback().props.children).toBe('')
    let finish!: (text: string) => void
    clipboard.getStringAsync.mockReturnValue(new Promise<string>((resolve) => { finish = resolve }))
    await act(async () => { press(); await Promise.resolve() })
    if (change === 'description') await act(() => { tree.update(<DescriptionCopyButton description="Third" />) })
    else await act(() => { advanceAccountGeneration() })
    await act(async () => { finish(description); await Promise.resolve() })
    expect(feedback().props.children).toBe('')
    expect(button().props.disabled).toBe(false)
  })

  it('empties one live region before a repeated copy without a second announcement API', async () => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
    await mount()
    const region = tree.root.findAll((node) => node.type === Text)[0]
    await act(async () => { press(); await Promise.resolve() })
    let finish!: (text: string) => void
    clipboard.getStringAsync.mockReturnValue(new Promise<string>((resolve) => { finish = resolve }))
    await act(async () => { press(); await Promise.resolve() })
    expect(tree.root.findAll((node) => node.type === Text)[0]).toBe(region)
    expect(feedback().props.children).toBe('')
    await act(async () => { finish(description); await Promise.resolve() })
    expect(feedback().props.children).toBe('habits.detail.descriptionCopied')
    expect(announce).not.toHaveBeenCalled()
    announce.mockRestore()
  })
})
