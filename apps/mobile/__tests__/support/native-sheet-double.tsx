import React from 'react'
import type { LayoutChangeEvent, ViewProps } from 'react-native'
import type { TrueSheetProps, DidDismissEvent, DismissAttemptEvent, MountEvent } from '@lodev09/react-native-true-sheet'

export const nativeSheetTestControls = { deferMount: false }

export class TrueSheet extends React.Component<TrueSheetProps> {
  private pendingPresent: (() => void) | null = null

  componentDidMount() {
    this.props.onMount?.({ nativeEvent: null } as MountEvent)
    const footer = this.props.footer as React.ReactElement<ViewProps> | undefined
    footer?.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 76 } } } as LayoutChangeEvent)
  }

  get isMountPending() { return this.pendingPresent !== null }

  present = () => nativeSheetTestControls.deferMount
    ? new Promise<void>(resolve => { this.pendingPresent = resolve })
    : Promise.resolve()

  completeMount() {
    this.pendingPresent?.()
    this.pendingPresent = null
  }

  dismiss = () => {
    // WHY: Cancelling a lazy mount resolves both promises without a dismissal event. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/src/TrueSheet.tsx#L524-L558
    if (this.pendingPresent) {
      this.completeMount()
      return Promise.resolve()
    }
    this.props.onDidDismiss?.({ nativeEvent: null } as DidDismissEvent)
    return Promise.resolve()
  }

  attempt(path: 'hardware back' | 'back gesture' | 'swipe down' | 'backdrop') {
    if (this.props.dismissible !== false) {
      void this.dismiss()
      return
    }
    if (path === 'backdrop') return
    this.props.onDismissAttempt?.({ nativeEvent: null } as DismissAttemptEvent)
    if (path === 'hardware back' || path === 'back gesture') this.props.onBackPress?.()
  }

  render() {
    return <>{this.props.header}{this.props.children}{this.props.footer}</>
  }
}
