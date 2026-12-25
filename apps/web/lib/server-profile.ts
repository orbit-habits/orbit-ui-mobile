import { cache } from 'react'
import { API } from '@orbit/shared/api'
import { profileSchema } from '@orbit/shared/types/profile'
import { serverRenderFetch } from '@/lib/server-fetch'

// WHY: The root layout and the page of one document share this read. It never refreshes the token: a Server Component cannot store the new cookies, and the API accepts a refresh token one time. The proxy refreshes the token before the render. https://nextjs.org/docs/app/api-reference/functions/cookies
export const readRenderProfile = cache(() => serverRenderFetch(
  API.profile.get,
  { cache: 'no-store', signal: AbortSignal.timeout(10000) },
  profileSchema,
))
