import { useRouter } from 'expo-router'

export function useOpenHabit() {
  const router = useRouter()
  return (id: string, date: string) => router.push({ pathname: '/habits/[id]', params: { id, date } })
}
