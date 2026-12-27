'use client'

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createUsePendingOperationRevision } from '@orbit/shared/hooks'

export const usePendingOperationRevision = createUsePendingOperationRevision({ useCallback, useLayoutEffect, useMemo, useRef, useState })
