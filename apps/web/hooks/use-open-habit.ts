import { useRouter } from 'next/navigation'

export function habitHref(id: string, date: string) {
  return `/habits/${id}?date=${date}`
}

export function useOpenHabit() {
  const router = useRouter()
  return (id: string, date: string) => router.push(habitHref(id, date))
}
