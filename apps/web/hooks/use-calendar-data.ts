'use client'

import { useEffect, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createCalendarDataHooks } from '@orbit/shared/hooks'
import { calendarMonthResponseSchema, type CalendarMonthResponse } from '@orbit/shared/types/habit'
import { ApiClientError } from '@orbit/shared/utils'
import { fetchWithThrottle } from '@/lib/throttle-fetch'

async function fetchCalendarMonth(
  monthStart: string,
  monthEnd: string,
): Promise<CalendarMonthResponse> {
  const url = `${API.habits.calendarMonth}?dateFrom=${monthStart}&dateTo=${monthEnd}`
  const res = await fetchWithThrottle(url)
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new ApiClientError(res.status, body?.error ?? `Failed with status ${res.status}`)
  }
  return calendarMonthResponseSchema.parse(await res.json())
}

export const { useCalendarData, useCalendarRange } = createCalendarDataHooks({
  useEffect,
  useMemo,
  useQueryClient,
  useQuery,
  fetchCalendarMonth,
})
