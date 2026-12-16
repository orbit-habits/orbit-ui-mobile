import { z } from 'zod'

const pendingStateSchema = z.object({ state: z.string().min(1), purpose: z.string().optional() })

function readPending(raw: string | undefined): z.infer<typeof pendingStateSchema> | null {
  if (!raw) return null
  try {
    return pendingStateSchema.safeParse(JSON.parse(raw) as unknown).data ?? null
  } catch { return null }
}

export function readPendingState(raw: string | undefined): string | null {
  return readPending(raw)?.state ?? null
}

/** True when the attempt connects a calendar to an account that the person already has. It is not a sign-in. */
export function isPendingCalendarConnect(raw: string | undefined): boolean {
  return readPending(raw)?.purpose === 'calendar'
}
