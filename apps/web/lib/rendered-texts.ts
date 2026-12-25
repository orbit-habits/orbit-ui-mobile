import type { AbstractIntlMessages } from 'next-intl'

const runtime = globalThis as typeof globalThis & { orbitRenderedTexts?: Map<string, AbstractIntlMessages> }

// WHY: Next renders the root layout and the client components of one document in separate server bundles, and both need the same texts. https://nextjs.org/docs/app/getting-started/server-and-client-components#on-the-server
export const renderedTexts = runtime.orbitRenderedTexts ??= new Map<string, AbstractIntlMessages>()
