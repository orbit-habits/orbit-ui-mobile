import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import { lockReport } from "../lib/github.mjs"
import { REPO_ROOT, check, root, same } from "./_harness.mjs"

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

export const cases = async () => {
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
  for (const [name, rel, code, rule] of [
    ["style on Chip", "apps/mobile/components/a.tsx", "import { Chip } from '@/components/ui/chip'\nexport const A = () => <Chip style={{ marginTop: 4 }}>x</Chip>\n", "no-style-on-primitive"],
    ["className on aliased PillButton", "apps/web/components/a.tsx", "import { Button as PillButton } from '@/components/ui/pill-button'\nexport const A = () => <PillButton className=\"ml-4\">x</PillButton>\n", "no-style-on-primitive"],
    ["valueClassName on ListRow in .jsx", "apps/web/components/b.jsx", "import { ListRow } from './ui/list-row'\nexport const B = () => <ListRow title=\"x\" valueClassName=\"font-mono\" />\n", "no-style-on-primitive"],
    ["style on Text through a namespace import", "apps/mobile/components/c.js", "import * as Ui from '@/components/ui/text'\nexport const C = () => <Ui.Text style={{ color: 'red' }}>x</Ui.Text>\n", "no-style-on-primitive"],
    ["style on a rebound primitive", "apps/mobile/components/d.tsx", "import { OptionCard } from '@/components/ui/option-card'\nconst Card = OptionCard\nexport const D = () => <Card label=\"x\" style={{ margin: 1 }} />\n", "no-style-on-primitive"],
    ["style spread onto a primitive", "apps/mobile/components/e.tsx", "import { PersonalText } from '@/components/ui/personal-text'\nconst extra = { style: { margin: 1 } }\nexport const E = () => <PersonalText {...extra}>x</PersonalText>\n", "no-style-on-primitive"],
    ["text-[13px]", "apps/web/components/f.tsx", "export const F = () => <span className=\"font-medium text-[13px]\">x</span>\n", "no-arbitrary-text-size"],
    ["md:text-[11.5px]", "apps/web/components/g.jsx", "export const G = () => <p className={cn('flex', open && 'md:text-[11.5px]')}>x</p>\n", "no-arbitrary-text-size"],
    ["text-[12px]/[1.4]", "apps/web/components/h.js", "export const H = () => <p className=\"text-[12px]/[1.4]\">x</p>\n", "no-arbitrary-text-size"],
    ["t() in a span", "apps/web/components/i.tsx", "import { useTranslations } from 'next-intl'\nexport const I = () => { const t = useTranslations(); return <span>{t('a.b')}</span> }\n", "no-t-in-html-element"],
    ["t() in a conditional and a template literal", "apps/web/components/j.jsx", "import { useTranslations } from 'next-intl'\nexport const J = ({ on }) => { const t = useTranslations('x'); return <div>{on ? t('a') : t('b')}<p>{`${t('c')} !`}</p></div> }\n", "no-t-in-html-element"],
    ["t() held in a const and awaited getTranslations", "apps/web/components/k.tsx", "import { getTranslations } from 'next-intl/server'\nexport async function K() { const t = await getTranslations(); const title = t('a'); return <h1>{title}</h1> }\n", "no-t-in-html-element"],
    ["t.rich in a label element", "apps/web/components/l.js", "export const L = ({ t }) => <label>{t.rich('a', {})}</label>\n", "no-t-in-html-element"],
  ]) runCase(`primitive-${name.replace(/\W+/g, "")}`, `forbids ${name}`, {}, ({ write }) => write(rel, code), { status: 1, stdout: new RegExp(`${rel.replace(/[.\\/]/g, "\\$&")}:\\d+:\\d+ local/${rule}`) })
  runCase("primitive-allowed", "allows what the three rules do not forbid", {}, ({ write }) => {
    write("apps/mobile/components/ok.tsx", "import { View } from 'react-native'\nimport { Chip } from '@/components/ui/chip'\nimport { Text } from '@/components/ui/text'\nexport const Ok = ({ t }) => <View style={{ flex: 1 }}><Chip active>x</Chip><Text role=\"body\" fit=\"label\">{t('a')}</Text><span>{t('b')}</span></View>\n")
    write("apps/web/components/ok.tsx", "import { Chip } from '@/components/ui/chip'\nimport { Text } from '@/components/ui/text'\nimport { useTranslations } from 'next-intl'\nexport const Ok = () => { const t = useTranslations(); return <div className=\"text-sm md:text-[var(--fs-base)] w-[13px]\"><Chip>{t('a')}</Chip><Text role=\"body\" fit=\"label\">{t('b')}</Text><span aria-label={t('c')}>{'x'}</span></div> }\n")
    write("apps/web/components/other-button.tsx", "import { Button } from '@/components/ui/button'\nexport const Other = () => <Button className=\"ml-4\" style={{ margin: 1 }}>x</Button>\n")
  }, { status: 0 })
  runCase("primitive-inline-disable", "inline eslint config does not hide a message of the three rules", {}, ({ write }) => {
    write("apps/web/components/disabled.tsx", "/* eslint local/no-style-on-primitive: \"off\", local/no-arbitrary-text-size: \"off\", local/no-t-in-html-element: \"off\" */\nimport { Chip } from '@/components/ui/chip'\nimport { useTranslations } from 'next-intl'\n// eslint-disable-next-line local/no-style-on-primitive\nexport const D = () => { const t = useTranslations(); return <p className=\"text-[13px]\"><Chip className=\"x\">{t('a')}</Chip><span>{t('b')}</span></p> }\n")
  }, { status: 1, stdout: /^(?=[\s\S]*local\/no-style-on-primitive)(?=[\s\S]*local\/no-arbitrary-text-size)(?=[\s\S]*local\/no-t-in-html-element)/ })
  runCase("primitive-copy-edit", "passes a copy edit and a rename of files that already hold the three violations", { "apps/web/components/legacy.tsx": "import { Chip } from '@/components/ui/chip'\nexport const Legacy = () => <p className=\"text-[13px]\"><Chip style={{ margin: 1 }}>Old copy</Chip></p>\n" }, ({ git, write }) => { git("mv", "apps/web/components/legacy.tsx", "apps/web/components/legacy-row.tsx"); write("apps/web/components/legacy-row.tsx", "import { Chip } from '@/components/ui/chip'\nexport const Legacy = () => <p className=\"text-[13px]\"><Chip style={{ margin: 1 }}>New copy</Chip></p>\n") }, { status: 0 })
  runCase("primitive-raised", "fails a changed file that adds one more violation of a new rule", { "apps/web/components/legacy.tsx": "export const Legacy = () => <p className=\"text-[13px]\">x</p>\n" }, ({ write }) => write("apps/web/components/legacy.tsx", "export const Legacy = () => <p className=\"text-[13px]\"><b className=\"text-[11px]\">x</b></p>\n"), { status: 1, stdout: /legacy\.tsx:1:\d+ local\/no-arbitrary-text-size \(1 -> 2\)/ })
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
  const partBody = (n) => Array.from({ length: 18 }, (_, i) => `  const line${n}_${i} = "${n}-${i}"`).join("\n")
  const bigFile = (ns, extra = "") => `import { Text, View } from 'react-native'\n${ns.map((n) => `export function Part${n}() {\n${partBody(n)}\n  return <View><Text>{line${n}_0}</Text>${n === ns.at(-1) ? extra : ""}</View>\n}\n`).join("")}`
  runCase("split-quarter", "passes a 1-of-4 split below git default 50% copy similarity", { "apps/mobile/components/big.tsx": bigFile([1, 2, 3, 4]) }, ({ write }) => { write("apps/mobile/components/big.tsx", bigFile([1, 2, 3])); write("apps/mobile/components/fourth.tsx", bigFile([4])) }, { status: 0 })
  runCase("split-eighth", "passes a 1-of-8 split pooled with modified files whose count fell", { "apps/mobile/components/big.tsx": bigFile([1, 2, 3, 4, 5, 6, 7, 8]) }, ({ write }) => { write("apps/mobile/components/big.tsx", bigFile([1, 2, 3, 4, 5, 6, 7])); write("apps/mobile/components/eighth.tsx", bigFile([8])) }, { status: 0 })
  const screenOf = (src) => `import { Text, View } from 'react-native'\nimport { Part8 } from '${src}'\nexport function Screen() {\n${partBody(8).split("\n").slice(0, 6).join("\n")}\n  return <View><Text>{line8_0}</Text><Part8 /></View>\n}\n`
  runCase("split-importer", "passes a split whose small importer shares the boilerplate of the moved component", { "apps/mobile/components/big.tsx": bigFile([1, 2, 3, 4, 5, 6, 7, 8]), "apps/mobile/components/screen.tsx": screenOf("./big") }, ({ write }) => { write("apps/mobile/components/big.tsx", bigFile([1, 2, 3, 4, 5, 6, 7])); write("apps/mobile/components/eighth.tsx", bigFile([8])); write("apps/mobile/components/screen.tsx", screenOf("./eighth")) }, { status: 0 })
  runCase("split-delete", "passes a 6-way split that deletes the source file", { "apps/mobile/components/big.tsx": bigFile([1, 2, 3, 4, 5, 6]) }, ({ git, write }) => { git("rm", "-q", "apps/mobile/components/big.tsx"); for (const n of [1, 2, 3, 4, 5, 6]) write(`apps/mobile/components/part-${n}.tsx`, bigFile([n])) }, { status: 0 })
  runCase("split-overflow", "fails a 1-of-4 split when the extracted file raises the total count", { "apps/mobile/components/big.tsx": bigFile([1, 2, 3, 4]) }, ({ write }) => { write("apps/mobile/components/big.tsx", bigFile([1, 2, 3])); write("apps/mobile/components/fourth.tsx", bigFile([4], "<Text>Extra</Text>")) }, { status: 1, stdout: /local\/no-raw-text/ })
  runCase("duplicated", "fails a file copy that duplicates existing violations", { "apps/mobile/components/combined.tsx": baseCombined }, ({ write }) => write("apps/mobile/components/second.tsx", baseCombined), { status: 1, stdout: /local\/no-raw-text/ })
  rmSync(join(root, "lint-changed"), { recursive: true, force: true })
  const opens = (path) => lockReport({ files: ["tools/lint-changed.mjs"] }, { ticketLabels: ["Bug", "design-system"], fixPaths: [path] }).length === 0
  same(`${TOOL}: lockReport opens lint-changed only for the four text primitives`, ["apps/mobile/components/ui/text.tsx", "apps/mobile/components/ui/personal-text.tsx", "apps/web/components/ui/text.tsx", "apps/web/components/ui/personal-text.tsx", "apps/web/components/ui/badge.tsx", "apps/mobile/components/ui/badge.tsx"].map(opens), [true, true, true, true, false, false])
  for (const ws of ["apps/web", "apps/mobile"]) {
    const cwd = join(REPO_ROOT, ws), { ESLint } = createRequire(join(cwd, "package.json"))("eslint")
    const rules = (await new ESLint({ cwd }).calculateConfigForFile("components/x.tsx"))?.rules ?? {}
    same(`${ws}: workspace eslint config loads local rules without any changed-file rule`, [Object.keys(rules).some((k) => k.startsWith("local/")), ...["no-raw-text", "no-truncation-outside-primitives", "no-style-on-primitive", "no-arbitrary-text-size", "no-t-in-html-element"].map((name) => `local/${name}` in rules)], [true, false, false, false, false, false])
  }
}
