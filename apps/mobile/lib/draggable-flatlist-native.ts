export * from 'react-native'

// WHY: the list still imports a removed core scheduler; the resolver applies this adapter on Android and iOS, and web keeps the Metro default: https://github.com/computerjazz/react-native-draggable-flatlist/issues/627
export const InteractionManager = {
  runAfterInteractions(callback: () => void) {
    return requestIdleCallback(() => callback())
  },
}
