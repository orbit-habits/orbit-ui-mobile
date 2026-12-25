'use client'

import { useReducer, useRef } from 'react'
import { createUseGoalProgressEntry } from '@orbit/shared/hooks'

export const useGoalProgressEntry = createUseGoalProgressEntry({ useReducer, useRef })
