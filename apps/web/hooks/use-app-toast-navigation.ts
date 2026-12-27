'use client'

import { useEffect, useRef } from 'react'
import { createUseAppToastNavigation } from '@orbit/shared/hooks'
import { useAppToastStore } from '@/stores/app-toast-store'

export const useAppToastNavigation = createUseAppToastNavigation({
  useEffect,
  useRef,
  dismissAllToasts: () => useAppToastStore.getState().dismissAllToasts(),
})
