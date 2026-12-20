// WHY: a full re-export reads every getter of React Native, and the getter of PushNotificationIOS throws on iOS
export { findNodeHandle, LogBox, Platform, StyleSheet } from 'react-native'

// WHY: the list still imports a removed core scheduler; the resolver applies this adapter on Android and iOS, and web keeps the Metro defaulthttps://github.com/computerjazz/react-native-draggable-flatlist/issues/627
export const InteractionManager = {
  runAfterInteractions(callback: () => void) {
    return requestIdleCallback(() => callback())
  },
}
