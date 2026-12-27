'use client'

import { useEffect, useState } from 'react'
import { createUseChangedProgressFigures } from '@orbit/shared/hooks'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'

export const useChangedProgressFigures = createUseChangedProgressFigures({
  useState,
  useEffect,
  useReady: () => useUIPreferencesReadiness((state) => state.ready),
  getSeen: () => useUIStore.getState().progressFiguresSeen,
  setSeen: (values) => useUIStore.getState().setProgressFiguresSeen(values),
})
