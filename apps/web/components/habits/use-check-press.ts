'use client'

import { useState } from 'react'
import { createUseCheckPress, createUseSkipPress } from '@orbit/shared/hooks'

const adapters = { useState, requestFrame: (callback: () => void) => requestAnimationFrame(callback) }

export const useCheckPress = createUseCheckPress(adapters)
export const useSkipPress = createUseSkipPress(adapters)
