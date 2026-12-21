import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repository = join(dirname(fileURLToPath(import.meta.url)), "..")
const RULES = ["local/store-selector-required", "local/no-query-spread"]
const APPS = [
  { name: "web", host: "components/ui/throttle-screen.tsx", retrospective: "hooks/use-retrospective.ts" },
  { name: "mobile", host: "components/throttle-screen.tsx", retrospective: "hooks/use-retrospective.ts" },
]

const lint = async (app, text, filePath) => {
  const cwd = join(repository, "apps", app.name)
  const { ESLint } = createRequire(join(cwd, "package.json"))("eslint")
  const eslint = new ESLint({
    cwd,
    ruleFilter: ({ ruleId }) => RULES.includes(ruleId),
    overrideConfig: { languageOptions: { parserOptions: { projectService: false, project: null } } },
  })
  const [result] = await eslint.lintText(text, { filePath: join(cwd, filePath) })
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages))
  return result.messages
}

for (const app of APPS) {
  test(`${app.name} lint fails a store read with no selector`, async () => {
    const messages = await lint(app, "export function Probe() {\n  const { error } = useThrottleStore()\n  return error\n}\n", app.host)
    assert.deepEqual(messages.map(({ ruleId, severity }) => [ruleId, severity]), [["local/store-selector-required", 2]])
  })

  test(`${app.name} lint fails a hook that returns a spread query result`, async () => {
    const messages = await lint(app, "export function useProbe() {\n  const query = useQuery({ queryKey: ['probe'] })\n  return { ...query }\n}\n", app.host)
    assert.deepEqual(messages.map(({ ruleId, severity }) => [ruleId, severity]), [["local/no-query-spread", 2]])
  })

  test(`${app.name} lint fails a spread through a variable of another name`, async () => {
    const messages = await lint(app, "export function useProbe() {\n  const result = useQuery({ queryKey: ['probe'] })\n  return { ...result, ready: true }\n}\n", app.host)
    assert.deepEqual(messages.map(({ ruleId }) => ruleId), ["local/no-query-spread"])
  })

  test(`${app.name} lint accepts a selector, getState, a mutation spread and a queue item spread`, async () => {
    const text = [
      "export function useProbe() {",
      "  const error = useThrottleStore((state) => state.error)",
      "  const token = useAuthStore.getState().token",
      "  const mutation = useMutation({ mutationFn })",
      "  enqueue({ ...queueItem, attempts: 1 })",
      "  return { ...mutation, error, token }",
      "}",
      "",
    ].join("\n")
    assert.deepEqual(await lint(app, text, app.host), [])
  })
}
