import { useContext, useEffect, useState } from 'react'
import { NavigationContext } from 'expo-router/react-navigation'

/** False while the screen that holds the caller is behind another screen. A screen with no navigation is always in front. */
export function useIsScreenInFront() {
  const navigation = useContext(NavigationContext)
  const [inFront, setInFront] = useState(navigation === undefined)
  useEffect(() => {
    if (!navigation) return
    const read = () => setInFront(navigation.isFocused())
    const watches = [navigation.addListener('focus', read), navigation.addListener('blur', read)]
    read()
    return () => { for (const stop of watches) stop() }
  }, [navigation])
  return inFront
}
