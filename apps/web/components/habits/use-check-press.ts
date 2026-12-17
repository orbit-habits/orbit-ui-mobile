'use client'

import { useState } from 'react'
import { createUseCheckPress } from '@orbit/shared/hooks'

export const useCheckPress = createUseCheckPress({ useState, requestFrame: (callback) => requestAnimationFrame(callback) })
