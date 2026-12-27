function sonarAndUntypedJsConfigs(sonarjs, tseslint) {
  return [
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
  ]
}

const RESTRICTED_IMPORT_PATHS = [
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
]

module.exports = { RESTRICTED_IMPORT_PATHS, sonarAndUntypedJsConfigs }
