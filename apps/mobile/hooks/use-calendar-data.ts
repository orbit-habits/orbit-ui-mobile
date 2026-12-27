'use client'

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createCalendarDataHooks } from '@orbit/shared/hooks'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { apiClient } from '@/lib/api-client'

export const { useCalendarData, useCalendarRange } = createCalendarDataHooks({
  useMemo,
  useQueryClient,
  useQuery,
  fetchCalendarMonth: async (rangeStart, rangeEnd) => calendarMonthResponseSchema.parse(
    await apiClient<unknown>(`${API.habits.calendarMonth}?dateFrom=${rangeStart}&dateTo=${rangeEnd}`),
  ),
})
