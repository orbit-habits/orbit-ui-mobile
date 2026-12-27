'use client'

import { useEffect, useRef, useState } from 'react'
import { createUseAfterTypedTimes } from '@orbit/shared/hooks'

export const useAfterTypedTimes = createUseAfterTypedTimes({ useState, useRef, useEffect })
