'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPendingOperationCardStateHooks } from '@orbit/shared/hooks'

export const {
  usePendingOperationCardState,
  usePendingOperationStepUpVerification,
} = createPendingOperationCardStateHooks({
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
})
