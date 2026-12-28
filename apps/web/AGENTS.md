# apps/web: Next.js 16 and App Router

Web client. Server Components by default. Auth uses httpOnly cookies and a BFF proxy.

## Rules

- Next.js 16 differs from older versions. Read the guide in `node_modules/next/dist/docs/` before you use an API of it.
- Mutations go through Server Actions in `app/actions/*.ts`, with three exceptions. The changes of habits, goals, tags and checklists go through `apiMutate` (`lib/api-mutate.ts`) to the BFF route `app/api/[...path]/route.ts`, because Next runs one Server Action at a time and a Server Action takes no signal, so one change with no answer would hold every next one (orbit-tickets#3167). The route forwards `Idempotency-Key` and refuses a change whose `X-Orbit-Held-Account-Id` is another account. The cookie-setting auth routes in `app/api/auth/*` are BFF route handlers, because they own the httpOnly cookie. The SSE chat send in `hooks/use-chat-send-stream.ts` calls the BFF chat-stream route, because a Server Action cannot return a stream.
- A request to the API ends when no answer starts in 15 seconds (`fetchWithTimeLimit` and `requestTimeLimitFor` in `@orbit/shared/utils`). A path that waits for the AI, a stream, a file or the session refresh keeps its own limit.
- Server Actions read with `serverAuthFetch` and write with `serverAuthMutate`. Both forward the cookie. A Server Action strips a thrown error to `digest`, so wrap the body in `wrapServerAction` (`app/actions/action-result.ts`), which returns a serializable `ServerActionResult`.
- Cache refresh is client-side. Mutation hooks call `queryClient.invalidateQueries` with keys from `@orbit/shared/query`. Server Actions never call `revalidateTag` or `revalidatePath`.
- Persist a Zustand store with `skipHydration: true` and rehydrate it in `lib/providers.tsx`, to avoid an SSR mismatch.
- Form schemas live in `packages/shared/src/validation/*.ts`, so mobile uses the same rules.
- `app/api/[...path]/route.ts` forwards client requests to `orbit-api` with the cookie's bearer token. The mobile app calls `orbit-api` directly.
- A React inline style that sets a shorthand and then a longhand to `undefined` loses half the shorthand on the client only. Set both longhands.
