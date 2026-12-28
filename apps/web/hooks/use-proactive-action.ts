'use client'

import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createUseProactiveAction } from '@orbit/shared/hooks'
import { proactiveItemStatusSchema } from '@orbit/shared/types'
import { useProfile } from '@/hooks/use-profile'
import { useChatStore } from '@/stores/chat-store'
import { getSessionEpoch } from '@/lib/session-epoch'
import { reportProactiveActed } from '@/app/actions/chat'
import { fetchJson } from '@/lib/api-fetch'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getHeldAccountId } from '@/stores/auth-store'

export const useProactiveAction = createUseProactiveAction({
  useEffect, useRef, useMutation, useQuery, useQueryClient, useProfile, useChatStore, getSessionEpoch,
  requestStatus: (id, signal) => fetchJson(API.proactive.status(id), proactiveItemStatusSchema, { handlesPayGate: true }, signal),
  reportActed: (id) => reportProactiveActed(id, accountIntentWithOrigin(getHeldAccountId())),
})
