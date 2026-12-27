'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createUseCalendarEntryMutationLock } from '@orbit/shared/hooks'

export const useCalendarEntryMutationLock = createUseCalendarEntryMutationLock({
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
})
