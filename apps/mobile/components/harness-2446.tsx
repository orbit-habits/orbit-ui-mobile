import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Screen, ScreenContainer } from 'react-native-screens'
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function Pulse() {
  const width = useSharedValue(20)
  useEffect(() => {
    width.value = withRepeat(withTiming(80, { duration: 700 }), -1, true)
  }, [width])
  const style = useAnimatedStyle(() => ({ width: width.value }))
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', top: 40, right: 8, height: 8, backgroundColor: '#f60' }, style]}
    />
  )
}

function Mini() {
  return (
    <ScreenContainer style={{ flex: 1 }}>
      <Screen activityState={2} style={{ flex: 1 }}>
        <Text>mini</Text>
      </Screen>
    </ScreenContainer>
  )
}

export function Harness2446() {
  const router = useRouter()
  const [mini, setMini] = useState(false)

  useEffect(() => {
    let stopped = false
    const toggle = setInterval(() => setMini((value) => !value), 3)
    void (async () => {
      await sleep(8000)
      console.log('HARNESS_START')
      for (let index = 0; index < 30 && !stopped; index++) {
        router.push('/pic')
        await sleep(700)
        router.back()
        await sleep(700)
      }
      clearInterval(toggle)
      console.log('HARNESS_DONE')
    })()
    return () => {
      stopped = true
      clearInterval(toggle)
    }
  }, [router])

  return (
    <>
      <Pulse />
      {mini ? (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 120 }} collapsable={false} pointerEvents="none">
          <Mini />
        </View>
      ) : null}
    </>
  )
}
