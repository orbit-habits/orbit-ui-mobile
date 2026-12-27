import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler } from 'react-native'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { createUseDrillNavigationCore, type DrillNavigationState } from '@orbit/shared/hooks'
import { shouldRetryQuery } from '@orbit/shared/query'
import { habitDetailSchema, type HabitDetail, type NormalizedHabit } from '@orbit/shared/types/habit'
import { extractBackendStatus, formatAPIDate } from '@orbit/shared/utils'
import type { HabitVisibilityOptions, HabitVisibilityView } from '@orbit/shared/utils/habit-visibility'
import { apiClient } from '@/lib/api-client'

export type { DrillNavigationState }

async function fetchHabitDetail(habitId: string): Promise<HabitDetail> {
  if (!onlineManager.isOnline()) throw new TypeError('Network request failed')
  return habitDetailSchema.parse(await apiClient<unknown>(API.habits.get(habitId)))
}

const useDrillNavigationCore = createUseDrillNavigationCore({
  useDrillState: useState,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useQueryClient,
  useTranslate: () => useTranslation().t,
  fetchHabitDetail,
  shouldRetryDetail: (failureCount, error) => extractBackendStatus(error) === 429 && shouldRetryQuery(failureCount, error),
})

export function useDrillNavigation(
  habitsById: Map<string, NormalizedHabit>,
  lastUpdated: number,
  visibilityOptions?: HabitVisibilityOptions,
  view: HabitVisibilityView = 'all',
  todayStr = formatAPIDate(new Date()),
): DrillNavigationState {
  const navigation = useDrillNavigationCore(habitsById, lastUpdated, visibilityOptions, view, todayStr)
  const { currentParentId, drillBack } = navigation

  useEffect(() => {
    if (!currentParentId) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      drillBack()
      return true
    })
    return () => subscription.remove()
  }, [currentParentId, drillBack])

  return navigation
}
