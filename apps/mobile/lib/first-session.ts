import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { nativeBuildVersion } from 'expo-application'
import { randomUUID } from 'expo-crypto'
import { createFirstSession, firstSessionTransport } from '@orbit/shared/utils/first-session'

const key = 'orbit-first-session-v2'
const local = process.env.EXPO_PUBLIC_FACTORY_ANALYTICS
const token = local ? 'local' : process.env.EXPO_PUBLIC_POSTHOG_KEY

export const firstSession = token ? createFirstSession({
  platform: Platform.OS, build: nativeBuildVersion ?? 'unknown', uuid: randomUUID,
  optedOut: async () => (await AsyncStorage.getItem('analytics-opt-out')) === 'true',
  read: () => AsyncStorage.getItem(key),
  write: value => AsyncStorage.setItem(key, value),
  capture: firstSessionTransport(local ?? 'https://us.i.posthog.com', token, randomUUID),
}) : null
