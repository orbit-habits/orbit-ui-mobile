const actionRows = require("../../eslint-rules/action-rows.cjs")
// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config")
const expoConfig = require("eslint-config-expo/flat")
const tseslint = require("typescript-eslint")
const sonarjs = require("eslint-plugin-sonarjs")
const reactHooks = require("eslint-plugin-react-hooks")
const noComments = require("../../eslint-rules/no-comments.cjs")
const noGorhomSheet = require("../../eslint-rules/no-gorhom-sheet.cjs")
const noDynamicTailwindClass = require("../../eslint-rules/no-dynamic-tailwind-class.cjs")
const noSpaceXY = require("../../eslint-rules/no-space-x-y.cjs")
const requireFocusReplacement = require("../../eslint-rules/require-focus-replacement.cjs")
const willChangeDiscipline = require("../../eslint-rules/will-change-discipline.cjs")
const noSparkleAiMarker = require("../../eslint-rules/no-sparkle-ai-marker.cjs")
const noSpinner = require("../../eslint-rules/no-spinner.cjs")
const iconSizeGrid = require("../../eslint-rules/icon-size-grid.cjs")
const noPillRadiusOnStatic = require("../../eslint-rules/no-pill-radius-on-static.cjs")
const noOklch = require("../../eslint-rules/no-oklch-outside-web-tokens.cjs")
const noFullbleedButton = require("../../eslint-rules/no-fullbleed-button.cjs")
const maxButtonWords = require("../../eslint-rules/max-button-words.cjs")
const noTextIconAction = require("../../eslint-rules/no-text-icon-action.cjs")
const animatePresenceExit = require("../../eslint-rules/animate-presence-exit.cjs")
const animatePresenceStableKey = require("../../eslint-rules/animate-presence-stable-key.cjs")
const noArbitraryZindex = require("../../eslint-rules/no-arbitrary-zindex.cjs")
const noDecorativeGlow = require("../../eslint-rules/no-decorative-glow.cjs")
const noDoubleAssertion = require("../../eslint-rules/no-double-assertion.cjs")
const noFeatureKeyAssertion = require("../../eslint-rules/no-feature-key-assertion.cjs")
const noConstantEchoTest = require("../../eslint-rules/no-constant-echo-test.cjs")
const noSourceTextTest = require("../../eslint-rules/no-source-text-test.cjs")
const noCacheOrTranslatorSpy = require("../../eslint-rules/no-cache-or-translator-spy.cjs")
const noDraggableOnscroll = require("../../eslint-rules/no-draggable-onscroll.cjs")
const noJsxLogicalAnd = require("../../eslint-rules/no-jsx-logical-and.cjs")
const noOvershootEasing = require("../../eslint-rules/no-overshoot-easing.cjs")
const noRawFontFeatureTag = require("../../eslint-rules/no-raw-font-feature-tag.cjs")
const noRawGradient = require("../../eslint-rules/no-raw-gradient.cjs")
const noScrollListenerMotion = require("../../eslint-rules/no-scroll-listener-motion.cjs")
const noStateInAnimationFrame = require("../../eslint-rules/no-state-in-animation-frame.cjs")
const noStateOnPress = require("../../eslint-rules/no-state-on-press.cjs")
const noSideStripeBorder = require("../../eslint-rules/no-side-stripe-border.cjs")
const spacingScale = require("../../eslint-rules/spacing-scale.cjs")
const noUnjustifiedDisable = require("../../eslint-rules/no-unjustified-disable.cjs")
const storeSelectorRequired = require("../../eslint-rules/store-selector-required.cjs")
const noQuerySpread = require("../../eslint-rules/no-query-spread.cjs")
const { typeSource } = require("../../eslint-rules/type-source.cjs")

const LIE_1_EXCEPTIONS = [
  "__tests__/components/calendar-slide-motion.test.tsx",
  "__tests__/components/chat/pending-operation-card.test.tsx",
  "__tests__/components/navigation/bottom-tab-bar-geometry.test.tsx",
  "__tests__/components/navigation/notification-inbox-guided.test.tsx",
  "__tests__/components/turnstile-widget.test.tsx",
  "__tests__/components/ui/confirm-sheet-prop.test.tsx",
  "__tests__/components/ui/headless-portal.test.tsx",
  "__tests__/hooks/staging-share-links.test.tsx",
  "__tests__/lib/theme.test.ts",
  "__tests__/stores/auth-store.test.ts",
]
const LIE_2_EXCEPTIONS = [
  "__tests__/components/otp-input.test.tsx",
  "__tests__/components/ui/navigation-source.test.ts",
  "__tests__/lib/native-design-compatibility.test.ts",
  "__tests__/lib/orbit-widget.test.ts",
  "__tests__/lib/press-shape-contract.test.ts",
  "__tests__/plugins/ios-scene.test.ts",
  "__tests__/plugins/ios-widget-design.test.ts",
  "__tests__/plugins/ios-widget-loading-skeleton.test.ts",
  "__tests__/plugins/sdk-template.test.ts",
  "__tests__/reanimated-event-flush-patch.test.ts",
  "__tests__/screens/login-keyboard-geometry.test.tsx",
  "__tests__/scripts/configure-android-release-signing.test.ts",
  "__tests__/scripts/widget-header.test.ts",
]

const maxButtonWordControls = [
  { name: "button", labelProps: ["children"] },
  { name: "PillButton", labelProps: ["children", "label"], iconOnly: true },
  { name: "Button", labelProps: ["children", "label"], iconOnly: true },
  { name: "Chip", labelProps: ["children"] },
  { name: "Pressable", labelProps: ["children"], roles: ["button", "tab", "menuitem"] },
  { name: "SegmentedControl", collectionProps: ["options"] },
  { name: "BottomTabBar", collectionProps: ["items"] },
  { name: "ListRow", labelProps: ["title", "action.label"], iconAction: true },
  // Ruling 7 of #2121: a quick option is an answer of at most 4 words, and the destination action of a result dialog takes 4.
  { name: "ResultDialog", labelProps: ["primaryLabel"], maxWords: 4 },
]

// https://github.com/expo/expo/issues/43758 — eslint-config-expo@56 bundles react-hooks v7 and
// turns on its full recommended set (refs, immutability, purity, …) at error. This project owns
// the react-hooks rule surface (the curated subset re-registered below), so strip both the plugin
// registration and its rule entries from the Expo config before re-registering v7 with only the
// rules we opt into.
const expoConfigArray = Array.isArray(expoConfig) ? expoConfig : [expoConfig]
const patchedExpoConfig = expoConfigArray.map((c) => {
  if (!c) return c
  let next = c
  if (c.plugins && c.plugins["react-hooks"]) {
    const { ["react-hooks"]: _stripped, ...rest } = c.plugins
    next = { ...next, plugins: rest }
  }
  if (c.rules && Object.keys(c.rules).some((key) => key.startsWith("react-hooks/"))) {
    const rules = Object.fromEntries(
      Object.entries(c.rules).filter(([key]) => !key.startsWith("react-hooks/")),
    )
    next = { ...next, rules }
  }
  return next
})

module.exports = defineConfig([
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  ...patchedExpoConfig,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: typeSource(__dirname, ["**/*.d.ts", ".expo/types/**/*.d.ts"]),
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { sonarjs },
    rules: {
      "@typescript-eslint/no-unnecessary-condition": "error",
      ...Object.fromEntries(
        Object.keys(sonarjs.configs.recommended.rules ?? {})
          .filter((full) => {
            const rule = sonarjs.rules[full.replace("sonarjs/", "")]
            return rule?.meta?.type === "problem" && rule?.meta?.docs?.recommended === true
          })
          .map((full) => [full, "error"]),
      ),
      "sonarjs/cognitive-complexity": ["error", 15],
      "sonarjs/no-invariant-returns": "error",
      "no-restricted-syntax": ["error", {
        selector: "MemberExpression[computed=true][property.operator='-'][property.left.property.name='length'][property.right.type='Literal']:not(AssignmentExpression > MemberExpression.left)",
        message: "Read an element from the end with `.at(-n)` (Sonar S7755).",
      }],
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.d.ts"],
    plugins: {
      local: {
        rules: {
          "action-rows": actionRows,
          "no-comments": noComments,
          "no-gorhom-sheet": noGorhomSheet,
          "no-fullbleed-button": noFullbleedButton,
          "animate-presence-exit": animatePresenceExit,
          "animate-presence-stable-key": animatePresenceStableKey,
          "no-arbitrary-zindex": noArbitraryZindex,
          "no-decorative-glow": noDecorativeGlow,
          "no-double-assertion": noDoubleAssertion,
          "no-feature-key-assertion": noFeatureKeyAssertion,
          "no-constant-echo-test": noConstantEchoTest,
          "no-source-text-test": noSourceTextTest,
          "no-cache-or-translator-spy": noCacheOrTranslatorSpy,
          "no-draggable-onscroll": noDraggableOnscroll,
          "no-jsx-logical-and": noJsxLogicalAnd,
          "no-overshoot-easing": noOvershootEasing,
          "no-raw-font-feature-tag": noRawFontFeatureTag,
          "no-raw-gradient": noRawGradient,
          "no-scroll-listener-motion": noScrollListenerMotion,
          "no-state-in-animation-frame": noStateInAnimationFrame,
          "no-state-on-press": noStateOnPress,
          "no-side-stripe-border": noSideStripeBorder,
          "spacing-scale": spacingScale,
          "no-unjustified-disable": noUnjustifiedDisable,
          "no-dynamic-tailwind-class": noDynamicTailwindClass,
          "no-space-x-y": noSpaceXY,
          "require-focus-replacement": requireFocusReplacement,
          "will-change-discipline": willChangeDiscipline,
          "no-sparkle-ai-marker": noSparkleAiMarker,
          "no-spinner": noSpinner,
          "icon-size-grid": iconSizeGrid,
          "no-pill-radius-on-static": noPillRadiusOnStatic,
          "no-oklch-outside-web-tokens": noOklch,
          "max-button-words": maxButtonWords,
          "no-text-icon-action": noTextIconAction,
          "store-selector-required": storeSelectorRequired,
          "no-query-spread": noQuerySpread,
        },
      },
    },
    rules: {
      "local/action-rows": "error",
      "local/no-comments": "error",
      // DESIGN.md's spacing scale is cross-platform, but this rule was registered
      // ONLY in apps/web, so mobile spacing was completely ungated while AGENTS.md
      // described the gate without any platform qualifier. `error` from the start;
      // pre-existing mobile violations ride the committed suppressions baseline
      // so only new or changed code fails.
      // https://github.com/thomasluizon/orbit-ui-mobile/issues/539
      "local/spacing-scale": "error",
      "local/no-gorhom-sheet": "error",
      "local/no-fullbleed-button": ["error", { flagFullWidthProp: true }],
      "no-console": "error",
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "lucide-react",
              message: "Import icons from @/components/ui/icons.",
            },
            {
              name: "lucide-react-native",
              message: "Import icons from @/components/ui/icons.",
            },
            {
              name: "@tabler/icons-react",
              message: "Import icons from @/components/ui/icons.",
            },
            {
              name: "@tabler/icons-react-native",
              message: "Import icons from @/components/ui/icons.",
            },
            {
              name: "date-fns/locale",
              message: "Import a locale from its own file, such as date-fns/locale/pt-BR. This index loads every language.",
            },
          ],
        },
      ],

      // CSS-specific rules have no React Native StyleSheet surface.
      // `local/react19-api` remains scoped to web under #539.
      "local/animate-presence-exit": "error",
      "local/animate-presence-stable-key": "error",
      "local/no-arbitrary-zindex": "error",
      "local/no-double-assertion": "error",
      "local/no-feature-key-assertion": "error",
      "local/no-draggable-onscroll": "error",
      "local/no-jsx-logical-and": "error",
      "local/no-dynamic-tailwind-class": "error",
      "local/no-space-x-y": "error",
      "local/require-focus-replacement": "error",
      "local/will-change-discipline": "error",
      "local/no-sparkle-ai-marker": "error",
      "local/no-spinner": "error",
      "local/icon-size-grid": "error",
      "local/no-pill-radius-on-static": "error",
      "local/no-oklch-outside-web-tokens": "error",
      "local/no-overshoot-easing": "error",
      "local/no-raw-font-feature-tag": "error",
      "local/no-scroll-listener-motion": "error",
      "local/no-state-in-animation-frame": "error",
      "local/no-state-on-press": "error",
      "local/no-side-stripe-border": "error",
      "local/no-unjustified-disable": "error",

      "local/no-decorative-glow": "error",
      "local/no-raw-gradient": "error",
      "local/max-button-words": ["error", { controls: maxButtonWordControls }],
      "local/no-text-icon-action": "error",
      "local/store-selector-required": "error",
      "local/no-query-spread": "error",
    },
  },
  {
    files: ["components/ui/icons.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: [
      "**/*-sheet.tsx",
      "**/*-modal.tsx",
      "**/*-dialog.tsx",
      "**/*-drawer.tsx",
      "**/*-overlay.tsx",
      "**/*-prompt.tsx",
      "**/*-form.tsx",
      "**/*-celebration.tsx",
      "**/*-picker.tsx",
      "**/*-gate.tsx",
      "**/upgrade/**",
      "**/goal-detail-drawer/**",
      "**/calendar-sync.tsx",
      "**/wrapped-slide.tsx",
      "**/onboarding/**",
      "**/email-step.tsx",
      "**/code-step.tsx",
      "**/*empty-state.tsx",
      "**/*-no-data-state.tsx",
    ],
    rules: { "local/no-fullbleed-button": "off" },
  },
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/set-state-in-effect": "error",
      "react-hooks/preserve-manual-memoization": "error",
      "react-hooks/static-components": "error",
      // refs is enforced at "error": the former useRef-lazy-init reads during
      // render were converted to stable useState instances (Animated.Value) and
      // the render-phase ref writes were moved into effects, so no ref is read
      // or written during render. Keeps future ref-read-during-render out of CI.
      "react-hooks/refs": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    ignores: LIE_1_EXCEPTIONS,
    rules: { "local/no-constant-echo-test": "error" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    ignores: LIE_2_EXCEPTIONS,
    rules: { "local/no-source-text-test": "error" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    rules: { "local/no-cache-or-translator-spy": "error" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}", "test-mocks/**/*.{ts,tsx}"],
    rules: { "local/no-state-on-press": "off" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    rules: {
      "local/no-fullbleed-button": "off",
      "local/max-button-words": "off",
      "local/no-double-assertion": "off",
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/unbound-method": "off",
      "react/display-name": "off",
    },
  },
  {
    files: ["scripts/**/*.js", "plugins/**/*.js", "app.config.js", "metro.config.js", "babel.config.js"],
    languageOptions: {
      globals: {
        __dirname: "readonly",
        __filename: "readonly",
        module: "readonly",
        require: "readonly",
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "expo/no-dynamic-env-var": "off",
      "no-console": "off",
    },
  },
  {
    ignores: [
      "dist/**",
      ".expo/**",
      "android/**",
      "ios/**",
      "modules/*/android/build/**",
      "eslint.config.js",
    ],
  },
])
