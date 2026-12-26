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
  agentRules: false,
  devIndicators: false,
  output: 'standalone',
  reactCompiler: true,
  deploymentId: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA || undefined,
  outputFileTracingRoot: path.resolve(import.meta.dirname, '../..'),
  productionBrowserSourceMaps: false,
  skipTrailingSlashRedirect: true,
  transpilePackages: ['@orbit/shared', '@orbit/scene'],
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
    // WHY: Without it, a navigation that fails with no network loads the document, and the browser shows its own offline page. https://nextjs.org/docs/app/api-reference/config/next-config-js/useOffline
    useOffline: true,
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
}

type Webpack = NonNullable<NextConfig['webpack']>

// WHY: Next lets a page ask for few scripts, so webpack writes a part that several pages share into the script of each one. These limits give the part its own script, and a person downloads it one time. https://webpack.js.org/plugins/split-chunks-plugin/#splitchunksmaxinitialrequests
const shareParts: Webpack = (config, { isServer }) => {
  const split = config.optimization.splitChunks
  if (!isServer && split) {
    Object.assign(split, { maxInitialRequests: 60, maxAsyncRequests: 60, minSize: 12000 })
    // WHY: One of these parts is under the least size, so webpack writes a copy of it into the script of each sheet and page that uses it. Together they are one script. https://webpack.js.org/plugins/split-chunks-plugin/#splitchunkscachegroups
    split.cacheGroups = { ...split.cacheGroups, controls: { test: /[\\/]@radix-ui[\\/]react-(switch|checkbox|radio-group|use-previous|use-size)[\\/]/, name: 'controls', chunks: 'all', minChunks: 2, enforce: true } }
  }
  return config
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
  : withSentryConfig({ ...intlConfig, webpack: ((config, context) => shareParts(intlConfig.webpack?.(config, context) ?? config, context)) as Webpack }, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      silent: isSentryBuildSilent(process.env),
      widenClientFileUpload: true,
      // WHY: The Sentry SDK drops its debug logging branches from the client bundle. The `debug` option stays off here. https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/tree-shaking/
      webpack: { treeshake: { removeDebugLogging: true } },
      release: { name: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA || undefined },
      errorHandler: (error) => handleSentryBuildError(process.env, error),
    })
