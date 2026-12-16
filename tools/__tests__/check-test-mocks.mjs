import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

import { addedLines } from "../check-test-mocks.mjs"
import { check, root, same, stage } from "./_harness.mjs"

let fixtures = 0
const run = (status, name, lines, stderr) =>
  check("check-test-mocks.mjs", name, ["--files", stage(join("test-mocks", `fixture-${fixtures++}.test.tsx`), lines.join("\n"))], { status, stderr })
const fails = (name, lines, subject) => run(1, name, lines, new RegExp(`expect\\(${subject}\\)`))
const passes = (name, lines) => run(0, name, lines)

export const cases = () => {
  fails("a copy of the instance of advanced-api-keys.test.tsx at the base commit", [
    "const mocks = vi.hoisted(() => ({ apiClient: vi.fn(), performQueuedApiMutation: vi.fn(() => Promise.resolve(undefined)) }))",
    "vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))",
    "vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: mocks.performQueuedApiMutation }))",
    "it('wires the revoke mutation to the queued delete endpoint', async () => {",
    "  await asMutation(hook.current.revokeKeyMutation).mutationFn('k-1')",
    "  expect(mocks.performQueuedApiMutation).toHaveBeenCalledWith(expect.objectContaining({ method: 'DELETE' }))",
    "})",
  ], "mocks\\.performQueuedApiMutation")
  fails("an assertion on a hoisted mock of a lib module", [
    "const mocks = vi.hoisted(() => ({ apiClient: vi.fn() }))",
    "vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))",
    "it('lists', () => { expect(mocks.apiClient).toHaveBeenCalledWith(API.apiKeys.list) })",
  ], "mocks\\.apiClient")
  fails("an assertion on a named import of a mocked module", [
    "import { apiClient } from '@/lib/api-client'",
    "vi.mock('@/lib/api-client')",
    "it('lists', () => { expect(apiClient).not.toHaveBeenCalled() })",
  ], "apiClient")
  fails("an assertion on the calls of vi.mocked", [
    "import * as client from '../../lib/api-client'",
    "vi.mock('../../lib/api-client', () => ({ send: vi.fn() }))",
    "it('sends', () => { expect(vi.mocked(client.send).mock.calls[0]).toEqual([1]) })",
  ], "client\\.send\\.mock\\.calls\\.\\[\\]")
  fails("an assertion on a mock member of a hoisted object", [
    "const { router } = vi.hoisted(() => ({ router: { push: vi.fn() } }))",
    "vi.mock('@/hooks/use-router', () => ({ useRouter: () => router }))",
    "it('goes', () => { expect(router.push).toHaveBeenCalledOnce() })",
  ], "router\\.push")
  fails("an assertion on a mock of a dynamic import", [
    "vi.mock('@orbit/shared/api-client', () => ({ send: vi.fn() }))",
    "it('sends', async () => {",
    "  const { send } = await import('@orbit/shared/api-client')",
    "  expect(send).toHaveBeenCalled()",
    "})",
  ], "send")
  fails("an assertion on a spy of an imported module", [
    "import * as storage from '@/lib/step-up-storage'",
    "it('stores', () => {",
    "  const spy = vi.spyOn(storage, 'save')",
    "  expect(spy).toHaveBeenCalledTimes(1)",
    "})",
  ], "spy")
  fails("an assertion on an alias of vi.mocked", ["import { createGoal } from '@/app/actions/goals'", "vi.mock('@/app/actions/goals')", "const mockedCreateGoal = vi.mocked(createGoal)", "it('creates', () => { expect(mockedCreateGoal).toHaveBeenCalledOnce() })"], "mockedCreateGoal")
  fails("an assertion on a chained spy", ["import { useDraftStore } from '@/stores/draft'", "it('loads', () => { const rehydrate = vi.spyOn(useDraftStore.persist, 'rehydrate').mockResolvedValue(undefined); expect(rehydrate).toHaveBeenCalled() })"], "rehydrate")
  fails("an assertion on a spy that beforeEach assigns", ["import * as storage from '@/lib/step-up-storage'", "let spy", "beforeEach(() => { spy = vi.spyOn(storage, 'save') })", "it('stores', () => { expect(spy).toHaveBeenCalledTimes(1) })"], "spy")
  fails("an assertion on the member that a bare spy replaces", ["import * as storage from '@/lib/step-up-storage'", "it('stores', () => { vi.spyOn(storage, 'save'); expect(storage.save).toHaveBeenCalledAfter(fetchMock) })"], "storage\\.save")
  fails("a spy on getState() of a store that a static import binds", ["import { useThrottleStore } from '@/stores/throttle'", "it('resets', () => { const reset = vi.spyOn(useThrottleStore.getState(), 'reset'); expect(reset).toHaveBeenCalled() })"], "reset")
  fails("a spy on getState() of a store that await import binds", ["it('resets', async () => { const { useThrottleStore } = await import('@/stores/throttle'); const reset = vi.spyOn(useThrottleStore.getState(), 'reset'); expect(reset).toHaveBeenCalled() })"], "reset")
  fails("a spy on getState() of a store that vi.importActual binds", ["it('resets', async () => { const { useThrottleStore } = await vi.importActual('@/stores/throttle'); const reset = vi.spyOn(useThrottleStore.getState(), 'reset'); expect(reset).toHaveBeenCalled() })"], "reset")
  fails("a spy on getState() of an inline await import", ["it('x', async () => { const toast = vi.spyOn((await import('@/stores/app-toast-store')).useAppToastStore.getState(), 'showError'); expect(toast).not.toHaveBeenCalled() })"], "toast")
  fails("toHaveBeenCalledBefore on a mock", ["import { apiClient } from '@/lib/api-client'", "vi.mock('@/lib/api-client')", "it('lists', () => { expect(apiClient).toHaveBeenCalledBefore(fetchMock) })"], "apiClient")

  passes("an assertion on a stubbed fetch", [
    "const fetchMock = vi.fn()",
    "vi.stubGlobal('fetch', fetchMock)",
    "it('lists', () => { expect(fetchMock).toHaveBeenCalledWith('/api/keys') })",
  ])
  passes("an assertion on a mock of an external module", [
    "const { push } = vi.hoisted(() => ({ push: vi.fn() }))",
    "vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))",
    "it('goes', () => { expect(push).toHaveBeenCalledWith('/home') })",
  ])
  passes("a mock of a module of this repository that no call assertion reads", [
    "const mocks = vi.hoisted(() => ({ limit: 5 }))",
    "vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ limit: mocks.limit }) }))",
    "it('caps', () => { expect(mocks.limit).toBe(5) })",
  ])
  passes("a spy on a global", ["it('logs', () => { const spy = vi.spyOn(console, 'warn'); expect(spy).toHaveBeenCalled() })"])
  passes("a type import of a module of this repository", [
    "import type { Client } from '@/lib/api-client'",
    "it('is typed', () => { const client = vi.fn() as unknown as Client; expect(client).toHaveBeenCalled() })",
  ])
  passes("a callback prop that shares its name with a destructured factory parameter", [
    "vi.mock('@/components/child', () => ({ Child: ({ onClose }: { onClose: () => void }) => null }))",
    "it('closes', () => {",
    "  const onClose = vi.fn()",
    "  render(<Sheet onClose={onClose} />)",
    "  expect(onClose).toHaveBeenCalledTimes(1)",
    "})",
  ])
  passes("a callback prop that shares its name with a member of a factory parameter", [
    "vi.mock('@/components/field', () => ({ Field: (props: { onValueChange: (value: string) => void }) => props.onValueChange }))",
    "it('changes', () => {",
    "  const props = { onValueChange: vi.fn() }",
    "  render(<Form {...props} />)",
    "  expect(props.onValueChange).toHaveBeenCalledWith('a')",
    "})",
  ])
  passes("a callback prop that shares its name with a local of a factory", [
    "vi.mock('@/components/child', () => ({ Child: () => { const onOpenChange = () => {}; return onOpenChange } }))",
    "it('opens', () => {",
    "  const onOpenChange = vi.fn()",
    "  render(<Dialog onOpenChange={onOpenChange} />)",
    "  expect(onOpenChange).toHaveBeenCalledWith(true)",
    "})",
  ])
  passes("a callback prop that shares its name with a type member of a factory", [
    "vi.mock('@/components/child', () => ({ Child: (props: Readonly<{ onSelect: () => void }>) => null }))",
    "it('selects', () => {",
    "  const onSelect = vi.fn()",
    "  render(<List onSelect={onSelect} />)",
    "  expect(onSelect).toHaveBeenCalled()",
    "})",
  ])
  passes("a callback prop that shares its name with a JSX attribute of a factory", ["vi.mock('@/components/button', () => ({ Button: (props) => <Pressable onPress={props.onPress} /> }))", "it('presses', () => { const onPress = vi.fn(); render(<Row onPress={onPress} />); expect(onPress).toHaveBeenCalled() })"])
  passes("a callback prop that shares its name with a renamed binding of a factory", ["vi.mock('@/components/sheet', () => ({ Sheet: ({ onClose: close }) => close }))", "it('closes', () => { const onClose = vi.fn(); render(<Row onClose={onClose} />); expect(onClose).toHaveBeenCalled() })"])
  passes("a callback prop that shares its name with a method of a factory", ["vi.mock('@/components/flow', () => ({ flow: { onDone() {} } }))", "it('ends', () => { const onDone = vi.fn(); render(<Row onDone={onDone} />); expect(onDone).toHaveBeenCalled() })"])

  same("check-test-mocks.mjs: the added lines come from the new side of each hunk, and a pure deletion adds none", [...addedLines("@@ -3 +3 @@\n-a\n+b\n@@ -9,2 +9,0 @@\n-c\n-d\n@@ -20,0 +19,2 @@\n+e\n+f\n")], [3, 19, 20])
  const test = "apps/web/__tests__/list.test.tsx"
  const head = ["const mocks = vi.hoisted(() => ({ apiClient: vi.fn() }))", "vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))"]
  const older = "it('reads', () => { expect(mocks.apiClient).toHaveBeenCalledTimes(1) })"
  const repository = join(root, "test-mocks", "added-lines")
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@orbit.test", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], { cwd: repository, encoding: "utf8" })
  const save = (message, lines) => {
    stage(join("test-mocks", "added-lines", test), `${lines.join("\n")}\n`)
    git("add", "-A", "-f")
    git("commit", "-q", "-m", message)
  }
  mkdirSync(repository, { recursive: true })
  git("init", "-q")
  save("base", [...head, older])
  save("head", [...head, older, "it('writes', () => { expect(mocks.apiClient).toHaveBeenCalledWith('/a') })"])
  const against = (base) => ["--root", repository, ...base, "--files", test]
  check("check-test-mocks.mjs", "with no base, each assertion of a changed file fails", against([]), { status: 1, stderr: /^2 assertion[^]*:3 [^]*:4 / })
  check("check-test-mocks.mjs", "with a base, only the assertion on the added line fails", against(["--base", "HEAD~1"]), { status: 1, stderr: /^1 assertion[^]*list\.test\.tsx:4 / })
  check("check-test-mocks.mjs", "with a base that holds each assertion, the file passes", against(["--base", "HEAD"]), { status: 0 })
  stage(join("test-mocks", "added-lines", "new.test.tsx"), [...head, older].join("\n"))
  check("check-test-mocks.mjs", "with a base that does not hold the file, each assertion fails", ["--root", repository, "--base", "HEAD", "--files", "new.test.tsx"], { status: 1, stderr: /^1 assertion[^]*new\.test\.tsx:3 / })
  check("check-test-mocks.mjs", "--base with --all is a usage error", ["--base", "HEAD", "--all"], { status: 2, stderr: /usage/ })

  check("check-test-mocks.mjs", "a file that is not a test is left alone", ["--files", stage("test-mocks/not-a-test.tsx", "vi.mock('@/lib/x', () => ({ x: mocks.x }))\nexpect(mocks.x).toHaveBeenCalled()")], { status: 0 })
  check("check-test-mocks.mjs", "no argument is a usage error", [], { status: 2, stderr: /usage/ })
  check("check-test-mocks.mjs", "--files without a path is a usage error", ["--files"], { status: 2 })
  check("check-test-mocks.mjs", "--help exits 0", ["--help"], { status: 0, stdout: /usage/ })
}
