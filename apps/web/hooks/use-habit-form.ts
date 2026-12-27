'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslations } from 'next-intl'
import {
  createUseHabitForm,
  type HabitFormHelpers as CoreHabitFormHelpers,
  type HabitFormInput,
  type HabitFormOptions,
} from '@orbit/shared/hooks'
import { habitFormSchemaForType, type HabitFormData } from '@orbit/shared/validation'
import { useBackendFieldErrors } from './use-backend-field-errors'

export type { HabitFormOptions }
export type HabitFormHelpers = CoreHabitFormHelpers<UseFormReturn<HabitFormInput, unknown, HabitFormData>>

export const useHabitForm = createUseHabitForm<UseFormReturn<HabitFormInput, unknown, HabitFormData>>({
  useMemo,
  useCallback,
  useState,
  useEffect,
  useRef,
  useCreateForm: (defaultValues) =>
    useForm<HabitFormInput, unknown, HabitFormData>({
      resolver: (values, context, options) => zodResolver(habitFormSchemaForType(values.itemType))(values, context, options),
      defaultValues,
    }),
  useWatchValues: (form) => useWatch({ control: form.control }) as HabitFormInput,
  useBackendFieldErrors,
  useTranslate: () => {
    const t = useTranslations()
    return useCallback(
      (key: string, values?: Record<string, string | number | Date>) => t(key, values),
      [t],
    )
  },
})
