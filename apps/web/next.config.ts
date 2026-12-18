import type { NextConfig } from 'next'
import createNextIntlPlugin from 'next-intl/plugin'
import { withSentryConfig } from '@sentry/nextjs/config'
import path from 'node:path'
import { LEGACY_PROFILE_ROUTES } from '../../packages/shared/src/utils/profile-routes'

const withNextIntl = createNextIntlPlugin('./i18n/request.ts')

export function getLegacyRedirects() {
  return [
    { source: '/streak', destination: '/progress/streak', permanent: true },
    { source: '/achievements', destination: '/progress/achievements', permanent: true },
    { source: '/goals', destination: '/progress/goals', permanent: true },
    ...LEGACY_PROFILE_ROUTES.map(({ source, destination }) => ({ source, destination, permanent: true })),
  ]
}

const nextConfig: NextConfig = {
  output: 'standalone',
  // WHY: Memo code adds script size. This mode compiles only a function that carries 'use memo'. https://react.dev/reference/react-compiler/compilationMode
  reactCompiler: { compilationMode: 'annotation' },
  deploymentId: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA || undefined,
  outputFileTracingRoot: path.resolve(import.meta.dirname, '../..'),
  productionBrowserSourceMaps: false,
  skipTrailingSlashRedirect: true,
  transpilePackages: ['@orbit/shared'],
  typescript: { ignoreBuildErrors: process.env.ORBIT_HERMETIC_BUILD === '1' },
  redirects: getLegacyRedirects,
  async headers() {
    return [
      {
        source: '/.well-known/apple-app-site-association',
        headers: [{ key: 'Content-Type', value: 'application/json' }],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
        ],
      },
      {
        source: '/login',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
    ]
  },
  env: {
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || 'BCotrosa_VZSere_khAKbxMVRj-NZIuHs4lK4sep1Fv5N6fx8z-99q9-pDPeEs0GwKiwOwf44SiI4NN5XX-htow',
  },
  experimental: {
    // WHY: A visited destination stays in the client router cache for the stale time of the query cache, so a revisit commits at once.
    staleTimes: { dynamic: 300 },
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
}

const intlConfig = withNextIntl(nextConfig)

// WHY: The Docker release build has no CI variable. A release build sets the commit SHA, so it logs the upload result or the missing token.
export function isSentryBuildSilent(env: Record<string, string | undefined>) {
  return !env.CI && !env.SENTRY_AUTH_TOKEN && !env.NEXT_PUBLIC_WEB_COMMIT_SHA
}

// WHY: By default the plugin only logs a failed release or source map upload, so the build passes with no source map. A build with a token must fail instead.
export function handleSentryBuildError(env: Record<string, string | undefined>, error: Error) {
  if (env.SENTRY_AUTH_TOKEN) throw error
  console.warn(error)
}

export default process.env.NODE_ENV === 'development'
  ? intlConfig
  : withSentryConfig(intlConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      silent: isSentryBuildSilent(process.env),
      widenClientFileUpload: true,
      // WHY: The Sentry SDK drops its debug logging branches from the client bundle. The `debug` option stays off here. https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/tree-shaking/
      bundleSizeOptimizations: { excludeDebugStatements: true },
      release: { name: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA || undefined },
      errorHandler: (error) => handleSentryBuildError(process.env, error),
    })
