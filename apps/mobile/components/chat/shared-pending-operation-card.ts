'use client'

import { createElement, Fragment, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  createSharedPendingOperationCard,
  type PendingOperationVerificationProps,
  type SharedPendingOperationCardAdapterProps,
  type SharedPendingOperationCardRenderers,
} from '@orbit/shared/chat'
import { usePendingOperationCardState } from '@/hooks/use-pending-operation-card-state'
import { usePendingOperationRevision } from '@/hooks/use-pending-operation-revision'
import { dismissFocusedInput } from '@/lib/focused-field'
import { ConversationChange } from './conversation-motion'

export type PendingOperationCardAdapterProps = SharedPendingOperationCardAdapterProps<ReactNode>
export type PendingOperationCardRenderers = SharedPendingOperationCardRenderers<ReactNode>
export type { PendingOperationVerificationProps }

export const SharedPendingOperationCard = createSharedPendingOperationCard<ReactNode, ReactElement>({
  createElement: createElement as Parameters<typeof createSharedPendingOperationCard<ReactNode, ReactElement>>[0]['createElement'],
  Fragment,
  useState,
  useRef,
  useLayoutEffect,
  ConversationChange,
  usePendingOperationCardState,
  usePendingOperationRevision,
  beforeAct: dismissFocusedInput,
})
