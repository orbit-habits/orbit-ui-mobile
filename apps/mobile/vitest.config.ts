import { defaultExclude, defineConfig } from 'vitest/config'
import path from 'path'
import { transformWithOxc } from 'vite'
import { draggableFlatListNativeAdapter } from './scripts/draggable-flatlist-resolver.js'

const focusIndicatorTest = '__tests__/components/ui/selected-focus-indicator.test.tsx'
const signingCertificateTest = '__tests__/scripts/android-release-certificate.test.ts'

export default defineConfig({
  plugins: [{
    name: 'android-draggable-flatlist-adapter',
    enforce: 'pre',
    resolveId(moduleName, importer) {
      const nativeModule = moduleName === path.resolve(__dirname, './test-mocks/react-native.ts') ? 'react-native' : moduleName
      return importer ? draggableFlatListNativeAdapter(nativeModule, importer, 'android') : undefined
    },
  }, {
    name: 'rn-primitives-jsx',
    enforce: 'pre',
    transform(source, id) {
      if (!/\/node_modules\/@rn-primitives\/(portal|slot|dropdown-menu|dialog|select|toast|tabs|checkbox|switch|radio-group|slider|toggle)\/dist\/(index|slider|dropdown-menu|dialog|select|toast|tabs|checkbox|switch|radio-group|slider|toggle)\.m?js(?:\?v=\w+)?$/.test(id)) return
      return transformWithOxc(source, id, { lang: 'jsx' })
    },
  }],
  test: {
    env: { EXPO_PUBLIC_API_BASE: 'https://mobile-tests.invalid' },
    environment: 'node',
    globals: true,
    setupFiles: ['./test-setup-expo-runtime.ts', './test-setup.ts'],
    deps: {
      optimizer: {
        ssr: { enabled: true, include: ['@tabler/icons-react-native'] },
      },
    },
    server: {
      deps: {
        inline: ['@tabler/icons-react-native', /@rn-primitives\//, /react-native-gesture-handler/],
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'mobile',
          include: ['__tests__/**/*.test.{ts,tsx}'],
          exclude: [...defaultExclude, focusIndicatorTest, signingCertificateTest],
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        test: {
          name: 'mobile-focus',
          include: [focusIndicatorTest],
          maxWorkers: 1,
          sequence: { groupOrder: 2 },
        },
      },
      {
        extends: true,
        test: {
          name: 'mobile-signing',
          include: [signingCertificateTest],
          maxWorkers: 1,
          sequence: { groupOrder: 3 },
        },
      },
    ],
    maxWorkers: process.env.CI ? '100%' : '25%',
    testTimeout: 15000,
    hookTimeout: 15000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: './coverage',
      include: [
        'app/**/*.{ts,tsx}',
        'components/**/*.{ts,tsx}',
        'hooks/**/*.{ts,tsx}',
        'stores/**/*.ts',
        'lib/**/*.{ts,tsx}',
        'modules/orbit-widget/src/**/*.{ts,tsx}',
      ],
      exclude: [
        '**/*.d.ts',
        '**/*.styles.ts',
        '**/*-styles.ts',
        '**/styles.ts',
        'app/**/_layout.tsx',
        'app/(onboarding)/index.tsx',
        'app/(tabs)/calendar/_components/calendar-grid.tsx',
        'app/+not-found.tsx',
        'components/profile/advanced-sections.tsx',
        'app/auth-callback.tsx',
        'app/chat.tsx',
        'components/auth/code-step.tsx',
        'components/auth/email-step.tsx',
        'components/auth/login-atoms.tsx',
        'app/login.tsx',
        'app/privacy.tsx',
        'app/r/[code].tsx',
        'app/terms.tsx',
        'components/wrapped/wrapped-cover.tsx',
        'components/wrapped/wrapped-player.tsx',
        'components/wrapped/wrapped-slide.tsx',
        'app/wrapped.tsx',
        'components/chat/conflict-warning.tsx',
        'components/habits/use-linkable-goals.ts',
        'components/habits/habit-checklist.tsx',
        'components/habits/habit-form-fields/tag-editor-row.tsx',
        'components/navigation/bottom-tab-bar.tsx',
        'components/navigation/notification-detail-modal.tsx',
        'components/onboarding/feature-guide-drawer.tsx',
        'components/onboarding/onboarding-complete.tsx',
        'components/onboarding/onboarding-create-habit.tsx',
        'components/onboarding/onboarding-welcome.tsx',
        'components/referral/referral-drawer.tsx',
        'components/ui/app-date-picker.tsx',
        'components/ui/app-toast.tsx',
        'components/ui/bottom-sheet-app-text-input.tsx',
        'components/ui/expiry-warning.tsx',
        'components/ui/theme-toggle.tsx',
        'components/ui/trial-expired-modal.tsx',
        'components/ui/year-picker.tsx',
        'components/upgrade/plan-summary-card.tsx',
        'components/upgrade/play-billing-dashboard.tsx',
        'components/upgrade/pro-active-panel.tsx',
        'components/upgrade/usage-card.tsx',
        'components/version-update-drawer.tsx',
        'hooks/use-app-toast.ts',
        'hooks/use-date-format.ts',
        'hooks/use-habit-visibility.ts',
        'hooks/use-horizontal-swipe.ts',
        'hooks/use-undo-toast.ts',
        'lib/orbit-widget.ts',
        'lib/plural.ts',
        'lib/providers.tsx',
        'lib/sentry-init.ts',
        'lib/theme-provider.tsx',
        'lib/use-app-theme.ts',
        'modules/orbit-widget/src/OrbitWidgetModule.ts',
        'modules/orbit-widget/src/OrbitWidgetModule.web.ts',
        'modules/orbit-widget/src/OrbitWidgetView.tsx',
        'modules/orbit-widget/src/OrbitWidgetView.web.tsx',
        'stores/version-gate-store.ts',
      ],
      thresholds: {
        statements: 81,
        branches: 65,
        functions: 73,
        lines: 82,
      },
    },
  },
  resolve: {
    alias: [
      {
        find: /^expo-router$/,
        replacement: path.resolve(__dirname, './test-mocks/expo-router.ts'),
      },
      {
        find: 'expo-router/react-navigation',
        replacement: path.resolve(__dirname, './test-mocks/expo-router-react-navigation.ts'),
      },
      {
        find: '@lodev09/react-native-true-sheet',
        replacement: path.resolve(__dirname, './__tests__/support/native-sheet-double.tsx'),
      },
      {
        find: 'expo-asset',
        replacement: path.resolve(__dirname, './test-mocks/expo-asset.ts'),
      },
      {
        find: 'react-native/Libraries/Animated/NativeAnimatedHelper',
        replacement: path.resolve(__dirname, './test-mocks/native-animated-helper.ts'),
      },
      {
        find: /^react-native(\/.*)?$/,
        replacement: path.resolve(__dirname, './test-mocks/react-native.ts'),
      },
      {
        find: 'react-native-safe-area-context',
        replacement: path.resolve(__dirname, './test-mocks/react-native-safe-area-context.ts'),
      },
      {
        find: 'react-native-svg',
        replacement: path.resolve(__dirname, './test-mocks/react-native-svg.ts'),
      },
      {
        find: '@react-native-async-storage/async-storage',
        replacement: path.resolve(__dirname, './test-mocks/async-storage.ts'),
      },
      {
        find: '@react-native-community/netinfo',
        replacement: path.resolve(__dirname, './test-mocks/netinfo.ts'),
      },
      {
        find: /^react-native-gesture-handler$/,
        replacement: path.resolve(__dirname, './test-mocks/react-native-gesture-handler.ts'),
      },
      {
        find: 'react-native-reanimated',
        replacement: path.resolve(__dirname, './test-mocks/react-native-reanimated.ts'),
      },
      {
        find: 'react-native-worklets',
        replacement: path.resolve(__dirname, './test-mocks/react-native-worklets.ts'),
      },
      {
        find: /^expo$/,
        replacement: path.resolve(__dirname, './test-mocks/expo.ts'),
      },
      {
        find: /^expo-sqlite$/,
        replacement: path.resolve(__dirname, './test-mocks/expo-sqlite.ts'),
      },
      {
        find: /^expo-sqlite\/kv-store$/,
        replacement: path.resolve(__dirname, './test-mocks/expo-sqlite-kv-store.ts'),
      },
      {
        find: 'expo-blur',
        replacement: path.resolve(__dirname, './test-mocks/expo-blur.ts'),
      },
      {
        find: 'expo-task-manager',
        replacement: path.resolve(__dirname, './test-mocks/expo-task-manager.ts'),
      },
      {
        find: 'expo-notifications',
        replacement: path.resolve(__dirname, './test-mocks/expo-notifications.ts'),
      },
      {
        find: 'expo-constants',
        replacement: path.resolve(__dirname, './test-mocks/expo-constants.ts'),
      },
      {
        find: 'expo-store-review',
        replacement: path.resolve(__dirname, './test-mocks/expo-store-review.ts'),
      },
      {
        find: 'expo-file-system',
        replacement: path.resolve(__dirname, './test-mocks/expo-file-system.ts'),
      },
      {
        find: 'react-native-view-shot',
        replacement: path.resolve(__dirname, './test-mocks/react-native-view-shot.ts'),
      },
      {
        find: 'expo-crypto',
        replacement: path.resolve(__dirname, './test-mocks/expo-crypto.ts'),
      },
      {
        find: 'expo-sharing',
        replacement: path.resolve(__dirname, './test-mocks/expo-sharing.ts'),
      },
      {
        find: 'react-native-share',
        replacement: path.resolve(__dirname, './test-mocks/react-native-share.ts'),
      },
      {
        find: 'react-native-qrcode-svg',
        replacement: path.resolve(__dirname, './test-mocks/react-native-qrcode-svg.ts'),
      },
      {
        find: 'expo-iap',
        replacement: path.resolve(__dirname, './test-mocks/expo-iap.ts'),
      },
      {
        find: /^.+\.(png|jpg|jpeg|gif|webp)$/,
        replacement: path.resolve(__dirname, './test-mocks/file-asset.ts'),
      },
      {
        find: /^date-fns$/,
        replacement: path.resolve(__dirname, './test-mocks/date-fns.ts'),
      },
      {
        find: /^date-fns\/locale$/,
        replacement: path.resolve(__dirname, './test-mocks/date-fns-locale.ts'),
      },
      {
        find: '@/lib/use-app-theme',
        replacement: path.resolve(__dirname, './test-mocks/use-app-theme.ts'),
      },
      {
        find: '@/lib/theme-provider',
        replacement: path.resolve(__dirname, './test-mocks/theme-provider.ts'),
      },
      {
        find: '@orbit/shared/utils/dates',
        replacement: path.resolve(__dirname, './test-mocks/shared-dates.ts'),
      },
      { find: '@', replacement: path.resolve(__dirname) },
      {
        find: '@orbit/shared/utils/error-utils',
        replacement: path.resolve(__dirname, './test-mocks/error-utils.ts'),
      },
      { find: '@orbit/shared', replacement: path.resolve(__dirname, '../../packages/shared/src') },
      { find: '@orbit/shared/utils', replacement: path.resolve(__dirname, '../../packages/shared/src/utils') },
      { find: /^@orbit\/shared\/utils\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/utils/$1') },
      { find: '@orbit/shared/api', replacement: path.resolve(__dirname, '../../packages/shared/src/api') },
      { find: /^@orbit\/shared\/api\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/api/$1') },
      { find: '@orbit/shared/query', replacement: path.resolve(__dirname, '../../packages/shared/src/query') },
      { find: /^@orbit\/shared\/query\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/query/$1') },
      { find: '@orbit/shared/theme', replacement: path.resolve(__dirname, '../../packages/shared/src/theme') },
      { find: /^@orbit\/shared\/theme\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/theme/$1') },
      { find: '@orbit/shared/validation', replacement: path.resolve(__dirname, '../../packages/shared/src/validation') },
      { find: /^@orbit\/shared\/validation\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/validation/$1') },
      { find: '@orbit/shared/chat', replacement: path.resolve(__dirname, '../../packages/shared/src/chat') },
      { find: /^@orbit\/shared\/chat\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/chat/$1') },
      { find: '@orbit/shared/hooks', replacement: path.resolve(__dirname, '../../packages/shared/src/hooks') },
      { find: /^@orbit\/shared\/hooks\/(.*)$/, replacement: path.resolve(__dirname, '../../packages/shared/src/hooks/$1') },
    ],
  },
})
