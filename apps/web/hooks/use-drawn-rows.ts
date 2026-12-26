'use client'

import { startTransition, useEffect, useMemo, useState } from 'react'
import { createUseDrawnRows } from '@orbit/shared/hooks/drawn-rows-core'

export const useDrawnRows = createUseDrawnRows({ useState, useMemo, useEffect, startTransition })
