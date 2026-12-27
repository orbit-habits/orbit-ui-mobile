'use client'

import { useMemo, useState } from 'react'
import { createUseTagSuggestions } from '@orbit/shared/hooks'
import { useAccountGeneration } from '@/hooks/use-session-reset'

export const useTagSuggestions = createUseTagSuggestions({ useMemo, useState, useAccountGeneration })
