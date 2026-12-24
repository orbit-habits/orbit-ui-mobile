'use client'

import { useEffect, useRef, useState } from 'react'
import { createQuestionFlowHooks } from '@orbit/shared/hooks/question-flow-core'
import { captureGuidedFlowEvent } from '@/lib/posthog'

const { useFlowAnnouncement: announce } = createQuestionFlowHooks({ useState, useEffect, useRef, capture: (event) => captureGuidedFlowEvent(event) })

/** The text of the one polite live region of a page: a line that stays for one second is spoken, and a new step speaks nothing. */
export const useFlowAnnouncement = announce
