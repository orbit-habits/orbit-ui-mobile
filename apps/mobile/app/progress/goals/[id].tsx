import { useLocalSearchParams } from 'expo-router'
import { ProgressContent } from '@/components/progress/progress-content'

export default function ProgressGoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ProgressContent screen="goals" goalId={id} />
}
