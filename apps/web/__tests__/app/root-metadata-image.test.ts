import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { createTranslator } from 'next-intl'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createDefaultMetadata } from 'next/dist/lib/metadata/default-metadata'
import { createMetadataElements } from 'next/dist/lib/metadata/metadata-elements'
import type * as MetadataPrimitives from 'next/dist/lib/metadata/metadata-resolution-primitives'
import nextMetadataImageLoader from 'next/dist/build/webpack/loaders/next-metadata-image-loader'
import en from '@orbit/shared/i18n/en.json'
import { generateMetadata } from '@/app/layout'

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: 'meta') => createTranslator({ locale: 'en', messages: en, namespace }),
}))
vi.mock('next/font/local', () => ({ default: ({ variable }: { variable: string }) => ({ variable }) }))

const nodeRequire = createRequire(import.meta.url)
const serverOnlyPath = nodeRequire.resolve('server-only')
nodeRequire.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule
const { createSelectedMetadata, mergeMetadata, postProcessMetadata } = nodeRequire(
  'next/dist/lib/metadata/metadata-resolution-primitives',
) as typeof MetadataPrimitives

const webRoot = resolve(import.meta.dirname, '../..')
const metadataImagePath = resolve(webRoot, 'app/opengraph-image.png')
const publicImagePath = resolve(webRoot, 'public/og-image.png')

async function loadStaticOpenGraphImage() {
  expect(existsSync(metadataImagePath)).toBe(true)
  const raw = readFileSync(metadataImagePath)
  const content = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  Object.defineProperty(content, 'copy', {
    value(target: Uint8Array, targetStart = 0, start = 0, end = content.byteLength) {
      target.set(content.subarray(start, end), targetStart)
      return end - start
    },
  })
  type LoaderContext = ThisParameterType<typeof nextMetadataImageLoader>
  const context = {
    getOptions: () => ({ type: 'openGraph', segment: '', pageExtensions: ['tsx', 'ts', 'jsx', 'js'], basePath: '' }),
    resourcePath: metadataImagePath,
    rootContext: webRoot,
  } as unknown as LoaderContext
  const loaderSource = await nextMetadataImageLoader.call(context, content as unknown as Buffer)
  const imageDataMatch = /const imageData = (\{[^\n]+\})/.exec(loaderSource)
  const urlMatch = /url:\s*("[^"]+")/.exec(loaderSource)
  expect(imageDataMatch).not.toBeNull()
  expect(urlMatch).not.toBeNull()
  const imageData = JSON.parse(imageDataMatch![1]!) as { type: string; width: number; height: number }
  const url = JSON.parse(urlMatch![1]!) as string
  return [{ ...imageData, url }]
}

describe('root link preview metadata image', () => {
  it('loads the root layout with the real font and PostHog modules', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', '')
    const { geist } = await import('@/app/fonts')
    const { PostHogProvider } = await import('@/components/posthog-provider')
    expect(geist.variable).toBe('--font-geist')
    expect(renderToStaticMarkup(createElement(PostHogProvider, null, 'child'))).toBe('child')
    vi.unstubAllEnvs()
  })

  it('sets no fixed /og-image.png URL in generateMetadata', async () => {
    const metadata = await generateMetadata()
    expect(metadata.openGraph).not.toHaveProperty('images')
    expect(metadata.twitter).not.toHaveProperty('images')
  })

  it('keeps app/opengraph-image.png byte-identical to public/og-image.png', () => {
    expect(existsSync(metadataImagePath)).toBe(true)
    expect(readFileSync(metadataImagePath)).toEqual(readFileSync(publicImagePath))
  })

  it('resolves hashed opengraph-image.png URLs with 1200x630 dimensions for og:image and twitter:image', async () => {
    const metadata = await generateMetadata()
    const openGraphStatic = await loadStaticOpenGraphImage()
    const titleTemplates = { title: null, twitter: null, openGraph: null }
    const metadataContext = { trailingSlash: false, isStaticMetadataRouteFile: false }
    const merged = await mergeMetadata('/', Promise.resolve('/login'), {
      metadata,
      resolvedMetadata: createDefaultMetadata(),
      staticFilesMetadata: {
        icon: undefined,
        apple: undefined,
        openGraph: openGraphStatic,
        twitter: undefined,
        manifest: undefined,
      },
      titleTemplates,
      metadataContext,
      buildState: { warnings: new Set<string>() },
      leafSegmentStaticIcons: { icon: [], apple: [] },
    })
    const processed = postProcessMetadata(merged, null, titleTemplates, metadataContext)
    const selected = createSelectedMetadata(processed)
    const markup = renderToStaticMarkup(createElement(Fragment, null, ...createMetadataElements(selected)))
    const head = new DOMParser().parseFromString(`<head>${markup}</head>`, 'text/html').head

    const ogImage = head.querySelector('meta[property="og:image"]')?.getAttribute('content')
    const twitterImage = head.querySelector('meta[name="twitter:image"]')?.getAttribute('content')
    expect(ogImage).toMatch(/^https:\/\/app\.useorbit\.org\/opengraph-image\.png\?[0-9a-f]+$/)
    expect(twitterImage).toBe(ogImage)
    expect(head.querySelector('meta[property="og:image:width"]')?.getAttribute('content')).toBe('1200')
    expect(head.querySelector('meta[property="og:image:height"]')?.getAttribute('content')).toBe('630')
    expect(head.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe('summary_large_image')
  })
})
