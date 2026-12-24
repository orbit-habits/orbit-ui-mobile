'use client'

import { lazy } from 'react'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { createGoalHabitPicker } from '@orbit/shared/hooks'
import { useHabits } from '@/hooks/use-habit-queries'

/** The habit list and the lazy habit form of a goal. The guided goal flow shares this one instance. */
export const goalHabitPicker = createGoalHabitPicker({
  useState: useAccountScopedState, getAccountGeneration, useHabits: () => useHabits({}),
  loadModule: () => import('@/components/habits/create-habit-modal'), lazy,
})
