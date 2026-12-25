'use client'

import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { createOnboardingHoldHooks, createOnboardingHoldState, type OnboardingHoldState } from '@orbit/shared/stores'

export const useOnboardingHold = create<OnboardingHoldState>((set) => createOnboardingHoldState(set))

export const { useHoldOnboarding, useKeptProfile } = createOnboardingHoldHooks({ useState, useEffect, useOnboardingHold })
