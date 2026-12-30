'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import {
  domMax,
  LazyMotion,
  m,
  type Variants,
  useReducedMotion,
} from 'motion/react'
import {
  resolveMotionPreset,
  type MotionNavigationIntent,
} from '@orbit/shared/theme'
import {
  getRouteDirectionForIntent,
  isDirectNavigation,
  getRouteScenarioForIntent,
  resetRouteTransitionIntentIfCurrent,
  useRouteTransitionIntent,
} from '@/lib/motion/route-intent'

interface RouteTransitionShellProps {
  children: ReactNode
  className?: string
}

type RouteTransitionMotion = Readonly<{
  direction: -1 | 0 | 1
  vertical: boolean
  motionPreset: ReturnType<typeof resolveMotionPreset>
}>

interface RoutePathState {
  current: string
  hasNavigated: boolean
  intent: MotionNavigationIntent
  intentVersion: number
  previous: string
}

const routeVariants: Variants = {
  initial: ({ direction, motionPreset, vertical }: RouteTransitionMotion) => ({
    opacity: motionPreset.enterDuration === 0 ? 1 : 0,
    x: vertical ? 0 : direction * motionPreset.shift,
    y: vertical ? direction * motionPreset.shift : 0,
  }),
  animate: ({ motionPreset }: RouteTransitionMotion) => ({
    opacity: 1,
    x: 0,
    y: 0,
    transition: {
      duration: motionPreset.enterDuration / 1000,
      ease: motionPreset.enterEasing,
      ...(motionPreset.reducedMotionEnabled ? { x: { duration: 0 }, y: { duration: 0 } } : {}),
    },
  }),
}

export function RouteTransitionShell({
  children,
  className,
}: Readonly<RouteTransitionShellProps>) {
  const pathname = usePathname()
  const prefersReducedMotion = useReducedMotion()
  const routeIntent = useRouteTransitionIntent()
  const [routePaths, setRoutePaths] = useState<RoutePathState>(() => ({
    current: pathname,
    hasNavigated: false,
    intent: routeIntent.intent,
    intentVersion: routeIntent.version,
    previous: pathname,
  }))
  if (routePaths.current !== pathname) {
    setRoutePaths({
      current: pathname,
      hasNavigated: true,
      intent: routeIntent.intent,
      intentVersion: routeIntent.version,
      previous: routePaths.current,
    })
  }
  const instant = isDirectNavigation(routePaths.previous, pathname, routePaths.intent)
  const committedIntentVersion = routePaths.intentVersion

  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      resetRouteTransitionIntentIfCurrent(committedIntentVersion)
    }, 0)

    return () => {
      globalThis.clearTimeout(timer)
    }
  }, [committedIntentVersion, pathname])

  const transitionMotion = useMemo<RouteTransitionMotion>(
    () => {
      const transitionIntent = routePaths.intent
      return {
        direction: instant ? 0 : getRouteDirectionForIntent(transitionIntent),
        vertical: ['/upgrade', '/step-up'].includes(pathname) || ['/upgrade', '/step-up'].includes(routePaths.previous),
        motionPreset: {
          ...resolveMotionPreset(getRouteScenarioForIntent(transitionIntent), Boolean(prefersReducedMotion)),
          ...(instant ? { enterDuration: 0, exitDuration: 0, shift: 0 } : {}),
        },
      }
    },
    [pathname, prefersReducedMotion, routePaths.intent, routePaths.previous, instant],
  )

  return (
    <LazyMotion features={domMax}>
      <m.div
        data-route-motion=""
        key={pathname}
        className={className}
        custom={transitionMotion}
        variants={routeVariants}
        initial={routePaths.hasNavigated && !instant ? 'initial' : false}
        animate="animate"
      >
        {children}
      </m.div>
    </LazyMotion>
  )
}
