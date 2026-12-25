import { useLocalSearchParams } from 'expo-router'
import { ProfileSubscreen } from '../(tabs)/profile/_components/profile-subscreen'

/** The AI settings. A return from the code carries `at`, so the page starts again and reads the code as confirmed. */
export default function ProfileAiScreen() {
  const { at } = useLocalSearchParams<{ at?: string }>()
  return <ProfileSubscreen key={at ?? 'first'} screen="astra" />
}
