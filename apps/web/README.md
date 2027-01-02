# Orbit web

Next.js App Router. The browser holds the session in an httpOnly cookie and reaches `orbit-api` only through the routes of `app/api`.

What the code does not show:

- Next.js 16 differs from older versions. Its guide for the installed version is in `node_modules/next/dist/docs/`.
- A mutation is a Server Action in `app/actions`, with three exceptions. Habits, goals, tags and checklists go through `apiMutate`, because Next runs one Server Action at a time and one change with no answer would hold every next one. The sign-in routes of `app/api/auth` own the cookie. The chat send is a route, because a Server Action cannot return a stream.
- A Server Action strips a thrown error to its `digest`. `wrapServerAction` returns the error as a value.
- The cache refresh is in the browser: `queryClient.invalidateQueries` with the keys of `@orbit/shared/query`. A Server Action calls no `revalidateTag`.
- A saved Zustand store uses `skipHydration: true`, and `lib/providers.tsx` loads it. Without this, the server and the browser render different pages.
- An inline style that sets a shorthand and then a longhand to `undefined` loses half of the shorthand in the browser only. Set both longhands.
