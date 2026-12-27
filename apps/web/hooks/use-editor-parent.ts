'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createUseEditorParent } from '@orbit/shared/hooks'
import { useHabits } from './use-habit-queries'
import { useConfig } from './use-config'

export const useEditorParent = createUseEditorParent({
  useState,
  useQueryClient,
  useConfig,
  useReadHabits: (filters, enabled) => useHabits(filters, undefined, { enabled }),
})
