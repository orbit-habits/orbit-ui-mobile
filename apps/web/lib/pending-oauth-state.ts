import { z } from 'zod'

const pendingStateSchema = z.object({ state: z.string().min(1) })

export function readPendingState(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    return pendingStateSchema.safeParse(JSON.parse(raw) as unknown).data?.state ?? null
  } catch { return null }
}
