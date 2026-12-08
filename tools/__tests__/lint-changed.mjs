import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { REPO_ROOT, T, check, root, same, toolPath } from "./_harness.mjs"

const TOOL = "lint-changed.mjs"

const runCase = (label, name, baseFiles, mutate, expect) => {
  const directory = join(root, "lint-changed", label)
  mkdirSync(directory, { recursive: true })
  const git = (...args) => {
    const res = spawnSync("git", ["-C", directory, ...args], { encoding: "utf8" })
    if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`)
    return res.stdout.trim()
  }
  const write = (rel, body) => { mkdirSync(dirname(join(directory, rel)), { recursive: true }); writeFileSync(join(directory, rel), body) }
  for (const args of [["init", "-q", "--initial-branch=main"], ["config", "user.email", "gate@orbit.test"], ["config", "user.name", "Orbit Gate"]]) git(...args)
  write("README.md", "fixture\n")
  for (const [rel, body] of Object.entries(baseFiles)) write(rel, body)
  git("add", ".")
  git("commit", "-q", "-m", "base")
  const base = git("rev-parse", "HEAD")
  git("checkout", "-q", "-b", "fix/test")
  mutate({ directory, git, write })
  git("add", "-A")
  git("commit", "-q", "-m", "head")
  return check(TOOL, name, ["--root", directory, "--base", base], expect)
}

export const cases = () => {
  runCase("added-raw", "fails when a changed file adds a raw Text element and reports on the JSX line", {}, ({ write }) => {
    write("apps/mobile/components/row.tsx", "import { Text, View } from 'react-native'\nexport const Row = () => <View><Text>Label</Text></View>\n")
  }, { status: 1, stdout: /apps\/mobile\/components\/row\.tsx:2\b.*local\/no-raw-text/ })
  runCase("jsx-animated", "covers .jsx and forbids Animated.Text and createAnimatedComponent(Text) at JSX elements", {}, ({ write }) => {
    write("apps/mobile/components/anim.jsx", "import { Animated, Text, createAnimatedComponent } from 'react-native'\nconst AnimText = Animated.createAnimatedComponent(Text)\nconst Direct = createAnimatedComponent(Text)\nexport const A = () => <Animated.Text>One</Animated.Text>\nexport const B = () => <AnimText>Two</AnimText>\nexport const C = () => <Direct>Three</Direct>\n")
  }, { status: 1, stdout: /anim\.jsx:4\b.*local\/no-raw-text[\s\S]*anim\.jsx:5\b.*local\/no-raw-text[\s\S]*anim\.jsx:6\b.*local\/no-raw-text/ })
  runCase("import-only", "never reports at an import or on the shared Text primitive and covers .js", {}, ({ write }) => {
    write("apps/mobile/components/unused.js", "import { Animated, Text, View } from 'react-native'\nconst Box = Animated.createAnimatedComponent(View)\nexport const Row = () => <Box />\n")
    write("apps/mobile/components/safe.tsx", "import { Text } from '@/components/ui/text'\nexport const Safe = () => <Text role=\"body\" fit=\"label\">Whole</Text>\n")
    write("apps/web/components/map.tsx", "const CLS = { bad: 'truncate', good: 'block shrink-0' }\nexport const Good = () => <span className={CLS.good}>Whole</span>\n")
  }, { status: 0 })
  runCase("inline-disable", "inline eslint config does not hide a local/no-raw-text message", {}, ({ write }) => {
    write("apps/mobile/components/disabled.tsx", "/* eslint local/no-raw-text: \"off\" */\nimport { Text } from 'react-native'\n// eslint-disable-next-line local/no-raw-text\nexport const Row = () => <Text>Hidden</Text>\n")
  }, { status: 1, stdout: /local\/no-raw-text/ })
  for (const [name, rel, code] of [
    ["numberOfLines", "apps/mobile/components/a.tsx", "import { Text } from '@/components/ui/text'\nexport const A = () => <Text numberOfLines={1}>x</Text>\n"],
    ["ellipsizeMode", "apps/mobile/components/b.jsx", "export const B = (P) => <P.Item ellipsizeMode=\"tail\">x</P.Item>\n"],
    ["truncate", "apps/web/components/a.tsx", "export const A = () => <span className=\"min-w-0 truncate\">x</span>\n"],
    ["text-ellipsis", "apps/web/components/b.jsx", "export const B = () => <span className=\"overflow-hidden text-ellipsis\">x</span>\n"],
    ["line-clamp", "apps/web/components/c.tsx", "export const C = () => <p className=\"md:line-clamp-2\">x</p>\n"],
    ["[text-overflow:*]", "apps/web/components/d.js", "export const D = () => <div className=\"sm:[text-overflow:ellipsis]\">x</div>\n"],
  ]) runCase(`trunc-${name.replace(/\W+/g, "")}`, `forbids ${name} outside primitives`, {}, ({ write }) => write(rel, code), { status: 1, stdout: /local\/no-truncation-outside-primitives/ })
  runCase("primitives", "allows raw Text and truncation inside the fixed primitive list", {}, ({ write }) => {
    write("apps/mobile/components/ui/text.tsx", "import { Text as NativeText } from 'react-native'\nexport const Text = () => <NativeText numberOfLines={1} ellipsizeMode=\"tail\">x</NativeText>\n")
    write("apps/mobile/components/ui/personal-text.tsx", "import { Text } from 'react-native'\nexport const PersonalText = () => <Text numberOfLines={1}>x</Text>\n")
    write("apps/web/components/ui/text.tsx", "export const Text = () => <span className=\"truncate line-clamp-2\">x</span>\n")
    write("apps/web/components/ui/personal-text.tsx", "export const PersonalText = () => <span className=\"text-ellipsis [text-overflow:ellipsis]\">x</span>\n")
  }, { status: 0 })
  runCase("other-ui", "checks every other components/ui file like feature code", {}, ({ write }) => write("apps/web/components/ui/badge.tsx", "export const Badge = () => <span className=\"truncate\">New</span>\n"), { status: 1, stdout: /apps\/web\/components\/ui\/badge\.tsx.*local\/no-truncation-outside-primitives/ })
  runCase("copy-edit", "passes a copy edit that does not raise a rule count", { "apps/mobile/components/legacy.tsx": "import { Text } from 'react-native'\nexport const Legacy = () => <Text numberOfLines={1}>Old copy</Text>\n" }, ({ write }) => write("apps/mobile/components/legacy.tsx", "import { Text } from 'react-native'\nexport const Legacy = () => <Text numberOfLines={1}>Updated copy</Text>\n"), { status: 0 })
  const baseRow = (copy) => `import { Text, View } from 'react-native'\nexport function Row() {\n  return (\n    <View>\n      <Text numberOfLines={1}>${copy}</Text>\n    </View>\n  )\n}\n`
  runCase("rename", "passes a rename that keeps or lowers the base rule count", { "apps/mobile/components/old-name.tsx": baseRow("Same") }, ({ git, write }) => { git("mv", "apps/mobile/components/old-name.tsx", "apps/mobile/components/new-name.tsx"); write("apps/mobile/components/new-name.tsx", baseRow("Renamed copy")) }, { status: 0 })
  const baseCombined = "import { Text, View } from 'react-native'\nexport function FirstRow() {\n  return <View><Text>First label</Text></View>\n}\nexport function SecondRow() {\n  return <View><Text>Second label</Text></View>\n}\n"
  runCase("split", "passes a split across two files when counts do not rise", { "apps/mobile/components/combined.tsx": baseCombined }, ({ write }) => {
    write("apps/mobile/components/combined.tsx", "import { Text, View } from 'react-native'\nexport function FirstRow() {\n  return <View><Text>First label</Text></View>\n}\n")
    write("apps/mobile/components/second.tsx", "import { Text, View } from 'react-native'\nexport function SecondRow() {\n  return <View><Text>Second label</Text></View>\n}\n")
  }, { status: 0 })
  runCase("duplicated", "fails a file copy that duplicates existing violations", { "apps/mobile/components/combined.tsx": baseCombined }, ({ write }) => write("apps/mobile/components/second.tsx", baseCombined), { status: 1, stdout: /local\/no-raw-text/ })
  rmSync(join(root, "lint-changed"), { recursive: true, force: true })
  const source = existsSync(toolPath(TOOL)) ? readFileSync(toolPath(TOOL), "utf8") : ""
  same(`${TOOL}: primitive paths extracted by github.mjs match the exact fixed primitive list`, [...source.matchAll(/["'`]((?:apps|packages)\/[^"'`\s]+)["'`]/g)].map((m) => m[1]).sort(), ["apps/mobile/components/ui/personal-text.tsx", "apps/mobile/components/ui/text.tsx", "apps/web/components/ui/personal-text.tsx", "apps/web/components/ui/text.tsx"])
  for (const cfg of ["apps/web/eslint.config.mjs", "apps/mobile/eslint.config.js"]) T(`${cfg}: changed-file rules load only through overrideConfig`, !readFileSync(join(REPO_ROOT, cfg), "utf8").includes("no-raw-text") && !readFileSync(join(REPO_ROOT, cfg), "utf8").includes("no-truncation-outside-primitives"))
}
