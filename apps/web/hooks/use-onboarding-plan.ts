'use client'

import { useEffect, useState } from 'react'
import { createUseOnboardingPlan } from '@orbit/shared/hooks'
import { useProfile } from '@/hooks/use-profile'
import { useOffline } from '@/hooks/use-offline'

export const useOnboardingPlan = createUseOnboardingPlan({
  useState,
  useEffect,
  useProfile,
  useOffline,
})
