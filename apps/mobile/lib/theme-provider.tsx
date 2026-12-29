import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  // react-doctor-disable-next-line rn-prefer-reanimated -- Deliberate React Native Animated API shared across lib/motion.ts helpers and Animated.Value props. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  Animated,
  Appearance,
  StyleSheet,
  useColorScheme as useSystemColorScheme,
  View,
} from 'react-native'
import { API } from '@orbit/shared/api'
import type { ColorScheme, PaperMode } from '@orbit/shared/theme'
import type { ThemeMode } from '@orbit/shared/types/profile'
import { useProfile } from '@/hooks/use-profile'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { resolveActiveScheme } from './resolve-active-scheme'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { getAccountGeneration } from '@/lib/session-epoch'
import {
  createSurfaces,
  createTokensV2,
  getRuntimeTheme,
  radius,
  shadows,
  setRuntimeTheme,
  type AppRadius,
  type AppShadows,
  type AppSurfaces,
} from '@/lib/theme'
import { toAnimatedEasing, useResolvedMotionPreset } from '@/lib/motion'
import { createLastChoiceSaver, resolveAccessibleColorScheme } from '@orbit/shared/utils'

export interface ThemeContextValue {
  currentScheme: ColorScheme
  /** The paper of this part of the screen. Outside of a `Paper` it is the theme of the person. */
  currentTheme: PaperMode
  /** The theme that the person chose. */
  savedTheme: ThemeMode
  surfaces: AppSurfaces
  radius: AppRadius
  shadows: AppShadows
  applyTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function persistThemePreference(theme: ThemeMode, isCurrent?: () => boolean): Promise<unknown> {
  return performQueuedApiMutation({
    type: 'setThemePreference',
    scope: 'profile',
    endpoint: API.profile.themePreference,
    method: 'PUT',
    payload: { themePreference: theme },
    dedupeKey: 'profile-theme-preference',
    isCurrent,
  })
}

const saveLastTheme = createLastChoiceSaver<ThemeMode>()

export function ThemeProvider({
  captureTheme,
  children,
}: Readonly<{
  captureTheme: ThemeMode | null
  children: ReactNode
}>) {
  const systemScheme = useSystemColorScheme()
  const themeMotion = useResolvedMotionPreset('theme-change')
  const { profile, patchProfile } = useProfile()
  const reportSaveFailure = useSaveFailure()
  const [currentScheme, setCurrentScheme] = useState<ColorScheme>(
    () => resolveActiveScheme(profile) ?? resolveAccessibleColorScheme(null, true),
  )
  const [currentTheme, setCurrentTheme] = useState<ThemeMode>(
    () => captureTheme ?? (
      profile?.themePreference === 'light' || profile?.themePreference === 'dark'
        ? profile.themePreference
        : systemScheme === 'light' ? 'light' : 'dark'
    ),
  )
  const [transitionBackground, setTransitionBackground] = useState<string | null>(null)
  const transitionOpacity = useMemo(() => new Animated.Value(0), [])
  const transitionFrameRef = useRef<number | null>(null)
  const hasMountedRef = useRef(false)
  const previousThemeRef = useRef<{ scheme: ColorScheme; theme: ThemeMode }>({
    scheme: currentScheme,
    theme: currentTheme,
  })

  const runThemeTransition = useCallback((background: string) => {
    if (transitionFrameRef.current !== null) {
      cancelAnimationFrame(transitionFrameRef.current)
      transitionFrameRef.current = null
    }

    transitionOpacity.stopAnimation()
    if (themeMotion.reducedMotionEnabled) {
      setTransitionBackground(null)
      return
    }

    setTransitionBackground(background)
    transitionOpacity.setValue(1)

    transitionFrameRef.current = requestAnimationFrame(() => {
      Animated.timing(transitionOpacity, {
        toValue: 0,
        duration: themeMotion.enterDuration,
        easing: toAnimatedEasing(themeMotion.enterEasing),
        useNativeDriver: true,
      }).start(({ finished }: { finished: boolean }) => {
        transitionFrameRef.current = null
        if (finished) {
          setTransitionBackground(null)
        }
      })
    })
  }, [themeMotion, transitionOpacity])

  useEffect(() => {
    setRuntimeTheme({ scheme: currentScheme, themeMode: currentTheme })
  }, [currentScheme, currentTheme])

  useEffect(() => {
    return () => {
      if (transitionFrameRef.current !== null) {
        cancelAnimationFrame(transitionFrameRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      previousThemeRef.current = { scheme: currentScheme, theme: currentTheme }
      return
    }

    const previous = previousThemeRef.current
    if (
      captureTheme === null &&
      (previous.scheme !== currentScheme || previous.theme !== currentTheme)
    ) {
      const previousTokens = createTokensV2(previous.scheme, previous.theme)
      runThemeTransition(previousTokens.bg)
      previousThemeRef.current = { scheme: currentScheme, theme: currentTheme }
    }
  }, [captureTheme, currentScheme, currentTheme, runThemeTransition])

  const targetScheme = resolveActiveScheme(profile)
  const [previousTargetScheme, setPreviousTargetScheme] = useState<ColorScheme | null>(targetScheme)
  if (targetScheme !== null && targetScheme !== previousTargetScheme) {
    setPreviousTargetScheme(targetScheme)
    setCurrentScheme(targetScheme)
  }

  const targetTheme = captureTheme ?? (
    profile?.themePreference === 'dark' || profile?.themePreference === 'light'
      ? profile.themePreference
      : null
  )
  const [previousTargetTheme, setPreviousTargetTheme] = useState<ThemeMode | null>(targetTheme)
  if (targetTheme !== null && targetTheme !== previousTargetTheme) {
    setPreviousTargetTheme(targetTheme)
    setCurrentTheme(targetTheme)
  }

  const hasSeededThemeRef = useRef(false)

  useEffect(() => {
    if (!profile || captureTheme !== null) return

    if (profile.themePreference == null && !hasSeededThemeRef.current) {
      hasSeededThemeRef.current = true
      const detectedSystem = Appearance.getColorScheme()
      const detected: ThemeMode = detectedSystem === 'light' ? 'light' : 'dark'
      void Promise.resolve().then(() => setCurrentTheme(detected))
      patchProfile({ themePreference: detected })
      persistThemePreference(detected).catch(() => {
        // WHY: The server profile keeps no theme preference on failure, so the next mount seeds it again: https://github.com/orbit-habits/orbit-tickets/issues/2704
      })
    }
  }, [captureTheme, profile, patchProfile])

  const applyTheme = useCallback((theme: ThemeMode) => {
    const accountGeneration = getAccountGeneration()
    setCurrentTheme(theme)
    setRuntimeTheme({ scheme: getRuntimeTheme().scheme, themeMode: theme })
    patchProfile({ themePreference: theme })

    saveLastTheme({
      value: theme,
      previous: currentTheme,
      save: (choice) => persistThemePreference(choice, () => getAccountGeneration() === accountGeneration),
      onFail: (held, error) => {
        if (getAccountGeneration() !== accountGeneration) return
        setCurrentTheme(held)
        setRuntimeTheme({ scheme: getRuntimeTheme().scheme, themeMode: held })
        patchProfile({ themePreference: held })
        reportSaveFailure(error)
      },
    })
  }, [currentTheme, patchProfile, reportSaveFailure])

  const toggleTheme = useCallback(() => {
    applyTheme(currentTheme === 'dark' ? 'light' : 'dark')
  }, [applyTheme, currentTheme])

  const value = useMemo<ThemeContextValue>(() => ({
    currentScheme,
    currentTheme,
    savedTheme: currentTheme,
    surfaces: createSurfaces(currentScheme, currentTheme),
    radius,
    shadows,
    applyTheme,
    toggleTheme,
  }), [applyTheme, currentScheme, currentTheme, toggleTheme])

  return (
    <ThemeContext.Provider value={value}>
      <View style={styles.root}>
        {children}
        {transitionBackground ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.transitionOverlay,
              {
                opacity: transitionOpacity,
              },
            ]}
          >
            <View
              style={[
                styles.transitionBase,
                { backgroundColor: transitionBackground },
              ]}
            />
          </Animated.View>
        ) : null}
      </View>
    </ThemeContext.Provider>
  )
}

/** Changes the paper of its children: each part inside reads it through `useAppTheme`. */
export function PaperThemeProvider({ theme, paper, children }: Readonly<{ theme: ThemeContextValue; paper: PaperMode; children: ReactNode }>) {
  const value = useMemo<ThemeContextValue>(
    () => (theme.currentTheme === paper ? theme : { ...theme, currentTheme: paper, surfaces: createSurfaces(theme.currentScheme, paper) }),
    [paper, theme],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useThemeContext() {
  return useContext(ThemeContext)
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  transitionOverlay: {
    ...StyleSheet.absoluteFill,
  },
  transitionBase: {
    ...StyleSheet.absoluteFill,
  },
})
