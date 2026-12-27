'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createUseLoginCodeEntry } from '@orbit/shared/hooks'

export const useLoginCodeEntry = createUseLoginCodeEntry({ useCallback, useEffect, useRef, useState })
