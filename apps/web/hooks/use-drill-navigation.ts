'use client'

import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { API } from '@orbit/shared/api'
import { createUseDrillNavigationCore, type DrillNavigationState } from '@orbit/shared/hooks'
import { isUpstreamStarting, shouldRetryQuery } from '@orbit/shared/query'
import { habitDetailSchema, type HabitDetail, type NormalizedHabit } from '@orbit/shared/types/habit'
import { extractBackendStatus, formatAPIDate } from '@orbit/shared/utils'
import type { HabitVisibilityOptions, HabitVisibilityView } from '@orbit/shared/utils/habit-visibility'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { fetchJson } from '@/lib/api-fetch'
import { hasOpenOverlay } from '@/lib/overlay-stack'

export type { DrillNavigationState }

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

function isInsideOpenLayer(target: EventTarget | null): boolean {
  const node = target instanceof HTMLElement ? target : document.activeElement
  if (!(node instanceof HTMLElement)) return false
  return node.closest('[role="dialog"], [role="menu"]') !== null
}

async function fetchHabitDetail(habitId: string): Promise<HabitDetail> {
  if (!onlineManager.isOnline()) throw new TypeError('Network request failed')
  return habitDetailSchema.parse(await fetchJson<unknown>(API.habits.get(habitId)))
}

const useDrillNavigationCore = createUseDrillNavigationCore({
  useDrillState: useAccountScopedState,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useQueryClient,
  useTranslate: () => useTranslations(),
  fetchHabitDetail,
  shouldRetryDetail: (failureCount, error) =>
    navigator.onLine && (extractBackendStatus(error) === 429 || isUpstreamStarting(error)) && shouldRetryQuery(failureCount, error),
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
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || hasOpenOverlay() || isTextEntryTarget(event.target) || isInsideOpenLayer(event.target)) return
      event.preventDefault()
      drillBack()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [currentParentId, drillBack])

  return navigation
}
