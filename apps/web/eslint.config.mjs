import actionRows from "../../eslint-rules/action-rows.cjs"
import nextConfig from "eslint-config-next"
import nextCoreWebVitals from "eslint-config-next/core-web-vitals"
import nextTypeScript from "eslint-config-next/typescript"
import tseslint from "typescript-eslint"
import sonarjs from "eslint-plugin-sonarjs"
import noComments from "../../eslint-rules/no-comments.cjs"
import noFullbleedButton from "../../eslint-rules/no-fullbleed-button.cjs"
import animatePresenceExit from "../../eslint-rules/animate-presence-exit.cjs"
import animatePresenceStableKey from "../../eslint-rules/animate-presence-stable-key.cjs"
import noArbitraryZindex from "../../eslint-rules/no-arbitrary-zindex.cjs"
import noCalcPercentageWidth from "../../eslint-rules/no-calc-percentage-width.cjs"
import noDeadHref from "../../eslint-rules/no-dead-href.cjs"
import noDecorativeGlow from "../../eslint-rules/no-decorative-glow.cjs"
import noRejectingAnimationWait from "../../eslint-rules/no-rejecting-animation-wait.cjs"
import noDoubleAssertion from "../../eslint-rules/no-double-assertion.cjs"
import noFeatureKeyAssertion from "../../eslint-rules/no-feature-key-assertion.cjs"
import noConstantEchoTest from "../../eslint-rules/no-constant-echo-test.cjs"
import noSourceTextTest from "../../eslint-rules/no-source-text-test.cjs"
import noCacheOrTranslatorSpy from "../../eslint-rules/no-cache-or-translator-spy.cjs"
import noDynamicTailwindClass from "../../eslint-rules/no-dynamic-tailwind-class.cjs"
import noGradientText from "../../eslint-rules/no-gradient-text.cjs"
import noJsxLogicalAnd from "../../eslint-rules/no-jsx-logical-and.cjs"
import noNestedComponentDefinition from "../../eslint-rules/no-nested-component-definition.cjs"
import noOvershootEasing from "../../eslint-rules/no-overshoot-easing.cjs"
import noPlaceholderAlt from "../../eslint-rules/no-placeholder-alt.cjs"
import noRawFontFeatureTag from "../../eslint-rules/no-raw-font-feature-tag.cjs"
import noRawGradient from "../../eslint-rules/no-raw-gradient.cjs"
import noScrollListenerMotion from "../../eslint-rules/no-scroll-listener-motion.cjs"
import noStateInAnimationFrame from "../../eslint-rules/no-state-in-animation-frame.cjs"
import noSideStripeBorder from "../../eslint-rules/no-side-stripe-border.cjs"
import noSpaceXY from "../../eslint-rules/no-space-x-y.cjs"
import noUnjustifiedDisable from "../../eslint-rules/no-unjustified-disable.cjs"
import spacingScale from "../../eslint-rules/spacing-scale.cjs"
import noUserScalableNo from "../../eslint-rules/no-user-scalable-no.cjs"
import react19Api from "../../eslint-rules/react19-api.cjs"
import requireDialogTitle from "../../eslint-rules/require-dialog-title.cjs"
import requireFocusReplacement from "../../eslint-rules/require-focus-replacement.cjs"
import noSparkleAiMarker from "../../eslint-rules/no-sparkle-ai-marker.cjs"
import noSpinner from "../../eslint-rules/no-spinner.cjs"
import iconSizeGrid from "../../eslint-rules/icon-size-grid.cjs"
import noPillRadiusOnStatic from "../../eslint-rules/no-pill-radius-on-static.cjs"
import hoverTransition from "../../eslint-rules/hover-transition.cjs"
import willChangeDiscipline from "../../eslint-rules/will-change-discipline.cjs"
import maxButtonWords from "../../eslint-rules/max-button-words.cjs"
import noTextIconAction from "../../eslint-rules/no-text-icon-action.cjs"
import noMutatingServerAuthFetch from "../../eslint-rules/no-mutating-server-auth-fetch.cjs"
import storeSelectorRequired from "../../eslint-rules/store-selector-required.cjs"
import noQuerySpread from "../../eslint-rules/no-query-spread.cjs"
import { typeSource } from "../../eslint-rules/type-source.cjs"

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

const LIE_1_EXCEPTIONS = [
  "__tests__/components/auth/turnstile-widget.test.tsx",
  "__tests__/components/chat/pending-operation-card.test.tsx",
  "__tests__/components/habits/sortable-habit-item.test.tsx",
  "__tests__/components/ui/confirm-sheet-prop.test.tsx",
  "__tests__/perf/run-lighthouse.test.ts",
  "__tests__/proxy.test.ts",
  "__tests__/support/chromium.test.ts",
]
const LIE_2_EXCEPTIONS = [
  "__tests__/support/app-style-source.ts",
  "__tests__/app/fonts.test.ts",
  "__tests__/app/unused-motion-css.test.ts",
  "__tests__/components/calendar/calendar-grid-tokens.test.ts",
  "__tests__/components/habits/description-viewer.test.tsx",
  "__tests__/components/habits/habit-form-focus-treatments.test.tsx",
  "__tests__/components/habits/habit-form-press-scale.test.tsx",
  "__tests__/components/habits/habit-row.test.tsx",
  "__tests__/components/motion/list-motion.test.tsx",
  "__tests__/components/motion/tab-view-transition.test.tsx",
  "__tests__/components/navigation/notification-bell.test.tsx",
  "__tests__/components/navigation/route-context.test.tsx",
  "__tests__/components/shell/composer-motion.test.tsx",
  "__tests__/components/today/orbit-line-sentence-motion.test.tsx",
  "__tests__/components/ui/badge.test.tsx",
  "__tests__/components/ui/expanded-radio-text.test.tsx",
  "__tests__/components/ui/interaction-motion.test.tsx",
  "__tests__/components/ui/keyboard-reveal-group.test.tsx",
  "__tests__/components/ui/list-primitives.test.tsx",
  "__tests__/components/ui/navigation-source.test.ts",
  "__tests__/components/ui/pill-button.test.tsx",
  "__tests__/components/ui/pill-press-rules.test.ts",
  "__tests__/components/ui/press-content-scale.test.tsx",
  "__tests__/components/ui/press-shape.test.tsx",
  "__tests__/components/ui/press-transition-sweep.test.ts",
  "__tests__/components/ui/reduced-overlay-motion.test.ts",
  "__tests__/components/ui/select.test.tsx",
  "__tests__/components/ui/selection-indicator-ring.test.tsx",
  "__tests__/components/ui/selection-ring-width.test.ts",
  "__tests__/components/ui/selection-settle.test.ts",
  "__tests__/components/ui/sheet.test.tsx",
  "__tests__/components/ui/skeleton.test.tsx",
  "__tests__/components/ui/status-dot.test.tsx",
  "__tests__/components/ui/waiting-controls.test.tsx",
  "__tests__/lib/theme-dom.test.ts",
  "__tests__/service-worker.test.ts",
]

export default [
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  ...nextConfig,
  ...nextCoreWebVitals,
  ...nextTypeScript,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: typeSource(import.meta.dirname, ["**/*.d.ts"]),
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
          "no-fullbleed-button": noFullbleedButton,
          "animate-presence-exit": animatePresenceExit,
          "animate-presence-stable-key": animatePresenceStableKey,
          "no-arbitrary-zindex": noArbitraryZindex,
          "no-calc-percentage-width": noCalcPercentageWidth,
          "no-dead-href": noDeadHref,
          "no-decorative-glow": noDecorativeGlow,
          "no-double-assertion": noDoubleAssertion,
          "no-feature-key-assertion": noFeatureKeyAssertion,
          "no-constant-echo-test": noConstantEchoTest,
          "no-source-text-test": noSourceTextTest,
          "no-cache-or-translator-spy": noCacheOrTranslatorSpy,
          "no-rejecting-animation-wait": noRejectingAnimationWait,
          "no-dynamic-tailwind-class": noDynamicTailwindClass,
          "no-gradient-text": noGradientText,
          "no-jsx-logical-and": noJsxLogicalAnd,
          "no-nested-component-definition": noNestedComponentDefinition,
          "no-overshoot-easing": noOvershootEasing,
          "no-placeholder-alt": noPlaceholderAlt,
          "no-raw-font-feature-tag": noRawFontFeatureTag,
          "no-raw-gradient": noRawGradient,
          "no-scroll-listener-motion": noScrollListenerMotion,
          "no-state-in-animation-frame": noStateInAnimationFrame,
          "no-side-stripe-border": noSideStripeBorder,
          "no-space-x-y": noSpaceXY,
          "no-unjustified-disable": noUnjustifiedDisable,
          "spacing-scale": spacingScale,
          "no-user-scalable-no": noUserScalableNo,
          "react19-api": react19Api,
          "require-dialog-title": requireDialogTitle,
          "require-focus-replacement": requireFocusReplacement,
          "no-sparkle-ai-marker": noSparkleAiMarker,
          "no-spinner": noSpinner,
          "icon-size-grid": iconSizeGrid,
          "no-pill-radius-on-static": noPillRadiusOnStatic,
          "hover-transition": hoverTransition,
          "will-change-discipline": willChangeDiscipline,
          "max-button-words": maxButtonWords,
          "no-text-icon-action": noTextIconAction,
          "no-mutating-server-auth-fetch": noMutatingServerAuthFetch,
          "store-selector-required": storeSelectorRequired,
          "no-query-spread": noQuerySpread,
        },
      },
    },
    rules: {
      "local/action-rows": "error",
      "local/no-comments": "error",
      "local/no-fullbleed-button": ["error", { flagFullWidthProp: false }],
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

      "local/animate-presence-stable-key": "error",
      "local/no-arbitrary-zindex": "error",
      "local/no-calc-percentage-width": "error",
      "local/no-dead-href": "error",
      "local/no-double-assertion": "error",
      "local/no-feature-key-assertion": "error",
      "local/no-rejecting-animation-wait": "error",
      "local/no-gradient-text": "error",
      "local/no-jsx-logical-and": "error",
      "local/no-nested-component-definition": "error",
      "local/no-overshoot-easing": "error",
      "local/no-placeholder-alt": "error",
      "local/no-raw-font-feature-tag": "error",
      "local/no-side-stripe-border": "error",
      "local/no-unjustified-disable": "error",
      "local/no-user-scalable-no": "error",
      "local/require-dialog-title": "error",
      "local/will-change-discipline": "error",

      "local/no-decorative-glow": "error",
      "local/no-raw-gradient": "error",

      // Local rules fail immediately when violated.
      "local/animate-presence-exit": "error",
      "local/no-dynamic-tailwind-class": "error",
      "local/no-scroll-listener-motion": "error",
      "local/no-state-in-animation-frame": "error",
      "local/no-space-x-y": "error",
      "local/react19-api": "error",
      "local/require-focus-replacement": "error",
      "local/no-sparkle-ai-marker": "error",
      "local/no-spinner": "error",
      "local/icon-size-grid": "error",
      "local/no-pill-radius-on-static": "error",
      "local/hover-transition": "error",
      "local/max-button-words": ["error", { controls: maxButtonWordControls }],
      "local/no-text-icon-action": "error",

      // `error` with zero recorded violations. No suppression baseline exists.
      // https://github.com/thomasluizon/orbit-ui-mobile/issues/175
      "local/spacing-scale": "error",

      "local/no-mutating-server-auth-fetch": "error",
      "local/store-selector-required": "error",
      "local/no-query-spread": "error",
    },
  },
  {
    files: ["components/ui/icons.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.d.ts"],
    rules: {
      // #539 "enable, don't write": these ship with jsx-a11y and were entirely UNSET here,
      // not merely at warn. The codebase already satisfies all but one.
      "jsx-a11y/no-static-element-interactions": "error",
      "jsx-a11y/click-events-have-key-events": "error",
      "jsx-a11y/tabindex-no-positive": "error",
      "jsx-a11y/alt-text": "error",
      "react-hooks/exhaustive-deps": "error",

      // Staged at `warn` until remaining drag interactions are keyboard-operable.
      // This becomes `error` once that accessibility work lands.
      // https://github.com/thomasluizon/orbit-ui-mobile/issues/539
      "jsx-a11y/no-noninteractive-element-interactions": "warn",
    },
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
      "**/goal-detail-drawer/**",
      "**/calendar-sync/**",
      "**/onboarding/**",
      "**/(auth)/**",
      "**/*empty-state.tsx",
      "**/*-no-data-state.tsx",
    ],
    rules: { "local/no-fullbleed-button": "off" },
  },
  {
    rules: {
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
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}", "e2e/**/*.{ts,tsx}"],
    ignores: LIE_1_EXCEPTIONS,
    rules: { "local/no-constant-echo-test": "error" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}", "e2e/**/*.{ts,tsx}"],
    ignores: LIE_2_EXCEPTIONS,
    rules: { "local/no-source-text-test": "error" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    rules: { "local/no-cache-or-translator-spy": "error" },
  },
  {
    files: ["__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}", "e2e/**/*.{ts,tsx}"],
    rules: {
      "local/no-fullbleed-button": "off",
      "local/max-button-words": "off",
      "local/no-double-assertion": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/unbound-method": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
    },
  },
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "public/**",
      "*.config.{js,mjs,cjs,ts}",
    ],
  },
]
