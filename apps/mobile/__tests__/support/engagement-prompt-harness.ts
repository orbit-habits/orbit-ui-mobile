import React from 'react'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'

const TestRenderer = require('react-test-renderer')

export type PromptRenderedNode = {
  type: unknown
  props: { onPress?: () => void; accessibilityLabel?: string } & Record<string, unknown>
}

export type PromptRenderedTree = {
  root: { findAll: (predicate: (node: PromptRenderedNode) => boolean) => PromptRenderedNode[] }
  unmount: () => void
  update: (element: React.ReactNode) => void
}

export function renderPillButtonStub({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) {
  return React.createElement(
    'PillButtonStub',
    {
      ...props,
      onPress: props.onClick,
      accessibilityLabel: props.accessibleName ?? (typeof children === 'string' ? children : undefined),
    },
    children,
  )
}

export function findPromptNodesByType(tree: PromptRenderedTree, typeName: unknown) {
  return tree.root.findAll((node) => node.type === typeName)
}

export function resetEngagementPromptStores() {
  useEngagementPromptStore.setState({
    promptedMilestoneKeys: [],
    lastPromptedAtIso: null,
    homeEntryDismissed: false,
    armedPrompt: null,
  })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], openOverlayIds: [] })
}

export function createEngagementPromptRenderer() {
  let currentTree: PromptRenderedTree | null = null
  return {
    TestRenderer,
    async mount(element: React.ReactElement) {
      await TestRenderer.act(async () => {
        currentTree = TestRenderer.create(element)
        await Promise.resolve()
      })
      return currentTree!
    },
    unmount() {
      if (currentTree) {
        TestRenderer.act(() => currentTree!.unmount())
        currentTree = null
      }
    },
  }
}
