import { resolve } from 'node:path'
import { build, type Plugin } from 'esbuild'

const steadySignInFlow: Plugin = {
  name: 'steady-sign-in-flow',
  setup(fixtureBuild) {
    fixtureBuild.onResolve({ filter: /^\.\/use-login-flow$/ }, () => ({ path: resolve('e2e/layout/steady-sign-in-flow.ts') }))
  },
}

const withoutAppRouter: Plugin = {
  name: 'without-app-router',
  setup(fixtureBuild) {
    fixtureBuild.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: resolve('e2e/layout/fixture-next-navigation.ts') }))
    fixtureBuild.onResolve({ filter: /^next\/link$/ }, () => ({ path: resolve('e2e/layout/fixture-next-link.tsx') }))
  },
}

type FixtureOptions = Readonly<{ steadyFlow?: boolean; define?: Record<string, string> }>

/** Builds a sign-in layout fixture for the browser. The browser entry of Sentry takes the place of `@sentry/nextjs`, whose client entry pulls Next's router and its Node-only modules. */
export function buildSignInFixture(entry: string, options: FixtureOptions = {}) {
  return build({
    entryPoints: [resolve(entry)], bundle: true, write: false, metafile: true,
    platform: 'browser', format: 'iife', jsx: 'automatic', tsconfig: resolve('tsconfig.json'),
    alias: { '@sentry/nextjs': '@sentry/browser' },
    // WHY: the screens import the scene package, whose model files are fetched by URL. A fixture draws no scene, so the URL has a fixed value. https://esbuild.github.io/api/#define
    define: { 'import.meta.url': '"http://orbit-layout.test/"', 'process.env': '{}', 'process.env.NODE_ENV': '"production"', ...options.define },
    plugins: options.steadyFlow ? [withoutAppRouter, steadySignInFlow] : [withoutAppRouter],
  })
}

/** Returns the browser script of a sign-in layout fixture. */
export async function bundleSignInFixture(entry: string, options: FixtureOptions = {}) {
  const bundle = await buildSignInFixture(entry, options)
  return bundle.outputFiles[0]!.text
}
