import { usePrefersReducedMotion } from '@/lib/motion'
import { captureBuildEnabled } from '@/lib/capture-mode'
import { Tabs, usePathname } from 'expo-router'
import { useAppTheme } from '@/lib/use-app-theme'
import { TAB_SWITCH_DURATION, useTabSceneMotion } from '@/lib/tab-scene-motion'
import { tabScreenLayout } from '@/components/navigation/tab-screen-layout'

export default function TabLayout() {
  const { surfaces } = useAppTheme()
  const reducedMotion = usePrefersReducedMotion()
  const instant = captureBuildEnabled || reducedMotion
  const sceneMotionFor = useTabSceneMotion(usePathname(), instant)

  return (
    <Tabs
      backBehavior="history"
      screenLayout={tabScreenLayout}
      screenOptions={({ route }) => ({
        headerShown: false,
        ...(instant
          ? { animation: 'none' }
          : {
            transitionSpec: { animation: 'timing', config: { duration: TAB_SWITCH_DURATION } },
            sceneStyleInterpolator: () => ({ sceneStyle: sceneMotionFor(route.name) }),
          }),
        sceneStyle: { backgroundColor: surfaces.screen.backgroundColor },
        tabBarStyle: {
          backgroundColor: surfaces.screen.backgroundColor,
          display: 'none',
        },
      })}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="progress" />
      <Tabs.Screen name="profile" />
    </Tabs>
  )
}
