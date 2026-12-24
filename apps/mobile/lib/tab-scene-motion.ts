import { useLayoutEffect, useState } from 'react'
import { Animated } from 'react-native'
import { resolveMotionPreset } from '@orbit/shared/theme'
import { SHELL_ROOT_PATHS, resolveTabSwitchDirection } from '@orbit/shared/utils'
import { toAnimatedEasing } from '@/lib/motion'

const { enterDuration, exitDuration } = resolveMotionPreset('tab-switch')

/** How long a tab switch runs, so a leaving tab is out of sight after it. */
export const TAB_SWITCH_DURATION = Math.max(enterDuration, exitDuration)

export function getTabRoutePath(routeName: string): string {
  return routeName === 'index' ? '/' : `/${routeName}`
}

function createTabScene(visible: boolean) {
  const opacity = new Animated.Value(visible ? 1 : 0, { useNativeDriver: true })
  const enterDirection = new Animated.Value(0, { useNativeDriver: true })
  const { shift } = resolveMotionPreset('tab-switch')
  const travel = opacity.interpolate({ inputRange: [0, 1], outputRange: [shift, 0] })
  const style = { opacity, transform: [{ translateX: Animated.multiply(enterDirection, travel) }] }
  return { opacity, enterDirection, style }
}

function createTabSwitch(initialPath: string) {
  const scenes = new Map(SHELL_ROOT_PATHS.map((path) => [path, createTabScene(path === initialPath)]))
  let focusedPath = initialPath

  function settle() {
    for (const [path, scene] of scenes) {
      scene.opacity.stopAnimation()
      scene.enterDirection.setValue(0)
      scene.opacity.setValue(path === focusedPath ? 1 : 0)
    }
  }

  function animate(leavingPath: string, direction: -1 | 1, onRest: () => void) {
    const preset = resolveMotionPreset('tab-switch')
    const animations: Animated.CompositeAnimation[] = []
    for (const [path, scene] of scenes) {
      scene.opacity.stopAnimation()
      scene.enterDirection.setValue(path === focusedPath ? direction : 0)
      if (path === leavingPath) {
        animations.push(Animated.timing(scene.opacity, { duration: preset.exitDuration, easing: toAnimatedEasing(preset.exitEasing), toValue: 0, useNativeDriver: true }))
      } else if (path === focusedPath) {
        animations.push(Animated.timing(scene.opacity, { duration: preset.enterDuration, easing: toAnimatedEasing(preset.enterEasing), toValue: 1, useNativeDriver: true }))
      } else {
        scene.opacity.setValue(0)
      }
    }
    Animated.parallel(animations).start(({ finished }) => { if (!finished) return; settle(); onRest() })
  }

  return {
    show(pathname: string, instant: boolean, onRest: () => void) {
      const previousPath = focusedPath
      if (scenes.has(pathname)) focusedPath = pathname
      if (instant) return settle()
      if (focusedPath === previousPath) return
      const direction = resolveTabSwitchDirection(previousPath, focusedPath)
      if (direction === null) return settle()
      animate(previousPath, direction, onRest)
    },
    styleFor: (routeName: string) => scenes.get(getTabRoutePath(routeName))?.style ?? {},
  }
}

export function useTabSceneMotion(pathname: string, instant: boolean) {
  const [tabs] = useState(() => createTabSwitch(pathname))
  const [styleFor, setStyleFor] = useState(() => tabs.styleFor)
  useLayoutEffect(() => {
    tabs.show(pathname, instant, () => { setStyleFor(() => (routeName: string) => tabs.styleFor(routeName)) })
  }, [instant, pathname, tabs])
  return styleFor
}
