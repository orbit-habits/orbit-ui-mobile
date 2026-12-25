import tseslint from "typescript-eslint"
import sonarjs from "eslint-plugin-sonarjs"
import noComments from "../../eslint-rules/no-comments.cjs"
import noFullbleedButton from "../../eslint-rules/no-fullbleed-button.cjs"
import noDecorativeGlow from "../../eslint-rules/no-decorative-glow.cjs"
import noDoubleAssertion from "../../eslint-rules/no-double-assertion.cjs"
import noFeatureKeyAssertion from "../../eslint-rules/no-feature-key-assertion.cjs"
import noConstantEchoTest from "../../eslint-rules/no-constant-echo-test.cjs"
import noSourceTextTest from "../../eslint-rules/no-source-text-test.cjs"
import noCacheOrTranslatorSpy from "../../eslint-rules/no-cache-or-translator-spy.cjs"
import noOvershootEasing from "../../eslint-rules/no-overshoot-easing.cjs"
import noRawFontFeatureTag from "../../eslint-rules/no-raw-font-feature-tag.cjs"
import noRawGradient from "../../eslint-rules/no-raw-gradient.cjs"
import noOklch from "../../eslint-rules/no-oklch-outside-web-tokens.cjs"
import noUnjustifiedDisable from "../../eslint-rules/no-unjustified-disable.cjs"
import spacingScale from "../../eslint-rules/spacing-scale.cjs"
import { typeSource } from "../../eslint-rules/type-source.cjs"

const LIE_1_EXCEPTIONS = [
  "src/__tests__/astra-button.test.ts",
  "src/__tests__/astra-offers.test.ts",
  "src/__tests__/calendar-entries.test.ts",
  "src/__tests__/calendar-range.test.ts",
  "src/__tests__/calendar-slide-motion.test.ts",
  "src/__tests__/i18n.test.ts",
  "src/__tests__/interaction-clearance.test.ts",
  "src/__tests__/play-billing.test.ts",
  "src/__tests__/step-up.test.ts",
  "src/__tests__/time-parts.test.ts",
  "src/__tests__/validation-constants.test.ts",
]
const LIE_2_EXCEPTIONS = [
  "src/__tests__/backlog-port-source.test.ts",
  "src/__tests__/markdown.test.ts",
  "src/__tests__/progress.test.ts",
  "src/__tests__/typography.test.ts",
  "src/__tests__/utils-barrel-size.test.ts",
]

const LOCALE_INDEX = {
  name: "date-fns/locale",
  message: "Import a locale from its own file, such as date-fns/locale/pt-BR. This index loads every language.",
}
const SHARED_IMPORT_BOUNDARY =
  "packages/shared/AGENTS.md: put pure logic in a *-core module like tag-selection-core.ts and hooks in each app."

export default [
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: typeSource(import.meta.dirname, ["src/**/*.d.ts"]),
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
      "sonarjs/regex-complexity": "error",
    },
  },
  {
    files: ["src/utils/*-phrase-parser.ts", "src/__tests__/*-phrase-parser.test.ts"],
    rules: { "sonarjs/no-nested-conditional": "error" },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["**/*.d.ts"],
    plugins: {
      local: {
        rules: {
          "no-comments": noComments,
          "no-fullbleed-button": noFullbleedButton,
          "no-decorative-glow": noDecorativeGlow,
          "no-double-assertion": noDoubleAssertion,
          "no-feature-key-assertion": noFeatureKeyAssertion,
          "no-constant-echo-test": noConstantEchoTest,
          "no-source-text-test": noSourceTextTest,
          "no-cache-or-translator-spy": noCacheOrTranslatorSpy,
          "no-overshoot-easing": noOvershootEasing,
          "no-raw-font-feature-tag": noRawFontFeatureTag,
          "no-raw-gradient": noRawGradient,
          "no-oklch-outside-web-tokens": noOklch,
          "no-unjustified-disable": noUnjustifiedDisable,
          "spacing-scale": spacingScale,
        },
      },
    },
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...["react", "react-dom", "react-native", "next"].map((name) => ({
              name,
              message: SHARED_IMPORT_BOUNDARY,
            })),
            LOCALE_INDEX,
          ],
          patterns: [
            {
              group: ["react/*", "react-dom/*", "next/*", "react-native/*"],
              message: SHARED_IMPORT_BOUNDARY,
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression[source.value=/^(react|react-dom|react-native|next)(\\u002F|$)/]",
          message: SHARED_IMPORT_BOUNDARY,
        },
        {
          selector: "ImportExpression[source.type!='Literal']",
          message: `${SHARED_IMPORT_BOUNDARY} A dynamic import specifier must be a plain string literal so this boundary can read it.`,
        },
        {
          selector: "MemberExpression[computed=true][property.operator='-'][property.left.property.name='length'][property.right.type='Literal']:not(AssignmentExpression > MemberExpression.left)",
          message: "Read an element from the end with `.at(-n)` (Sonar S7755).",
        },
      ],
      "local/no-comments": "error",
      "local/no-double-assertion": "error",
      "local/no-feature-key-assertion": "error",
      // `theme/button.ts` owns the pill-button geometry, which is a component
      // dimension rather than layout rhythm; this is the config that actually
      // lints that file, so the exemption lives here.
      "local/spacing-scale": ["error", { exemptFiles: ["src/theme/button.ts"] }],
      "local/no-fullbleed-button": "error",
      "local/no-unjustified-disable": "error",
      // Shared is pure cross-platform TS with no logger and no UI console; any
      // console usage here reaches both bundles. Web and mobile already carry
      // this at error; the gap was flagged by the rule-vs-gate audit.
            "no-console": "error",

      // The #539 gates with a surface in pure data. This package is clean, so they are errors.
      "local/no-decorative-glow": "error",
      "local/no-overshoot-easing": "error",
      "local/no-raw-font-feature-tag": "error",
      "local/no-raw-gradient": "error",
      "local/no-oklch-outside-web-tokens": "error",

      // Staged at `warn`: 6 exported functions lack an explicit return type (query/keys.ts,
      // tour/tour-mock-data.ts, types/habit.ts, utils/{google-calendar-auth,
      // habit-form-helpers,notification-actions}.ts). This hardens the contract surface old
      // mobile clients read, so the annotations are worth adding deliberately rather than
      // inferring in bulk; flips to `error` once they land.
      // https://github.com/thomasluizon/orbit-ui-mobile/issues/539
      "@typescript-eslint/explicit-module-boundary-types": "warn",
    },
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
    files: ["src/__tests__/**/*.ts"],
    ignores: LIE_1_EXCEPTIONS,
    rules: { "local/no-constant-echo-test": "error" },
  },
  {
    files: ["src/__tests__/**/*.ts"],
    ignores: LIE_2_EXCEPTIONS,
    rules: { "local/no-source-text-test": "error" },
  },
  {
    files: ["src/__tests__/**/*.ts"],
    rules: { "local/no-cache-or-translator-spy": "error" },
  },
  {
    files: ["src/__tests__/**/*.ts", "**/*.test.ts", "**/*.spec.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [LOCALE_INDEX] }],
      "no-restricted-syntax": "off",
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
      "node_modules/**",
      "dist/**",
      "coverage/**",
      "src/types/__generated__/**",
      "*.config.{js,mjs,cjs,ts}",
    ],
  },
]
