import type { ReactElement } from 'react'
import { Text } from 'react-native'
import renderer from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { FlowScreen } from '@/components/ui/flow-screen'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { NativeDialog } from '@/components/ui/native-dialog'
import { OverlayHost } from '@/components/ui/overlay-host'
import { __emitKeyboardEvent } from '../../../test-mocks/react-native'
import { nativeWindows, renderNavigation } from './navigation-render'

vi.unmock('@/components/ui/sheet')

const WINDOWS: Record<string, (onClose: () => void) => ReactElement> = {
  'a page over the app': (onClose) => <FlowScreen label="Page" onDismiss={onClose}><Text>Page</Text></FlowScreen>,
  'a dialog': (onClose) => <OverlayHost><NativeDialog open title="Dialog" onOpenChange={onClose}><Text>Dialog</Text></NativeDialog></OverlayHost>,
  'a moment': (onClose) => <MomentOverlay label="Moment" onClose={onClose}><Text>Moment</Text></MomentOverlay>,
}

describe('the back key of Android in a window with the keyboard open', () => {
  it.each(Object.keys(WINDOWS))('closes only the keyboard first, and then %s', (name) => {
    const onClose = vi.fn()
    const tree = renderNavigation(WINDOWS[name]!(onClose))
    const back = () => { void renderer.act(() => nativeWindows(tree)[0]!.props.onRequestClose!()) }
    void renderer.act(() => __emitKeyboardEvent('keyboardDidShow'))
    back()
    expect(onClose).not.toHaveBeenCalled()
    void renderer.act(() => __emitKeyboardEvent('keyboardDidHide'))
    back()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
