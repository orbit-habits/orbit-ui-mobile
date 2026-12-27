'use client'

import { useCallback, useMemo, useState } from 'react'
import { createUseTagSelection, type TagSelectionState } from '@orbit/shared/hooks'

export type { TagSelectionState }
export const useTagSelection = createUseTagSelection({ useState, useMemo, useCallback })
