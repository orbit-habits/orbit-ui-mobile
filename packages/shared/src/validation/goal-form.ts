import { z } from 'zod'
import { utf16Length } from './utf16-length'
import {
  MAX_GOAL_DESCRIPTION_LENGTH,
  MAX_GOAL_TITLE_LENGTH,
  MAX_GOAL_UNIT_LENGTH,
} from './constants'

export const goalFormSchema = z.object({
  title: z
    .string()
    .trim()
    .check(utf16Length('min', 1, 'goals.form.titleRequired'))
    .check(utf16Length('max', MAX_GOAL_TITLE_LENGTH, 'goals.form.titleTooLong')),
  description: z.string().check(utf16Length('max', MAX_GOAL_DESCRIPTION_LENGTH)).optional().default(''),
  targetValue: z.number().positive().nullable().optional(),
  unit: z
    .string()
    .trim()
    .check(utf16Length('max', MAX_GOAL_UNIT_LENGTH, 'goals.form.unitTooLong'))
    .optional()
    .default(''),
  deadline: z.string().optional().default(''),
  habitIds: z.array(z.string()).optional().default([]),
  type: z.enum(['Standard', 'Streak']).optional().default('Standard'),
})

export function validateGoalForm(
  title: string,
  targetValue: number | null | undefined,
  unit: string,
): string | null {
  if (!targetValue || targetValue <= 0) {
    return 'goals.form.targetValueRequired'
  }
  if (!unit.trim()) {
    return 'goals.form.unitRequired'
  }
  if (unit.trim().length > MAX_GOAL_UNIT_LENGTH) {
    return 'goals.form.unitTooLong'
  }
  if (!title.trim()) {
    return 'goals.form.titleRequired'
  }
  if (title.trim().length > MAX_GOAL_TITLE_LENGTH) {
    return 'goals.form.titleTooLong'
  }
  return null
}

export function validateGoalProgressValue(value: number | null | undefined): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'goals.form.progressValueInvalid'
  }
  if (value < 0) {
    return 'goals.form.progressValueInvalid'
  }
  return null
}
