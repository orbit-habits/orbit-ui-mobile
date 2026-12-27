'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createSessionResetHooks } from '@orbit/shared/hooks'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'

export const {
  useAccountGeneration,
  useResetOnAccountChange,
  useAccountScopedState,
  useAccountBoundRouteRequest,
} = createSessionResetHooks({
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  getAccountGeneration: () => getAccountGeneration(),
  subscribeToAccountGeneration: (listener) => subscribeToAccountGeneration(listener),
})
