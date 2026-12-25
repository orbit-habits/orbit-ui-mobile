'use client'

import { useCallback, useState } from 'react'
import { createUseBreakdownSuggestionState } from '@orbit/shared/hooks'
import { useChatStore } from '@/stores/chat-store'

export const useBreakdownSuggestionState = createUseBreakdownSuggestionState({ useCallback, useState, useChatStore })
