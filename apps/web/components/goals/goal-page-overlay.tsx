'use client'

import { FlowScreen } from '@/components/ui/flow-screen'
import { GoalPage } from './goal-page'

/** The page of one goal over the screen that opened it: from a conversation or from a habit. */
export function GoalPageOverlay({ goalId, onClose, label, backLabel }: Readonly<{ goalId: string; onClose: () => void; label: string; backLabel: string }>) {
  return <FlowScreen label={label} onDismiss={onClose}><GoalPage goalId={goalId} onBack={onClose} backLabel={backLabel} /></FlowScreen>
}
