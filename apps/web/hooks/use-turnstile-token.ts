'use client'

import { useEffect, useState } from 'react'
import { createUseTurnstileToken } from '@orbit/shared/hooks/turnstile-token-core'

export const useTurnstileToken = createUseTurnstileToken({ useEffect, useState })
