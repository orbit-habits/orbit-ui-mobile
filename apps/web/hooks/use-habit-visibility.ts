'use client'

import { useMemo } from 'react'
import { createUseHabitVisibility } from '@orbit/shared/hooks'

export const useHabitVisibility = createUseHabitVisibility({ useMemo })
