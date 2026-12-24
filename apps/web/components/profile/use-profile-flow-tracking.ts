'use client'

import { useEffect, useRef, useState } from 'react'
import { createQuestionFlowHooks } from '@orbit/shared/hooks/question-flow-core'
import { captureGuidedFlowEvent } from '@/lib/posthog'

const { useGuidedFlowTracking } = createQuestionFlowHooks({ useState, useEffect, useRef, capture: (event) => captureGuidedFlowEvent(event) })

/** Reports the step views and the abandon of one run of a profile flow, as the question frame did. */
export const useProfileFlowTracking = useGuidedFlowTracking
