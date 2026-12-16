import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { check, root } from "./_harness.mjs"

const write = (repository, files) => {
  for (const [path, content] of Object.entries(files)) {
    const target = join(repository, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

const stageRepository = (label, files, untracked = {}) => {
  const repository = join(root, "self-comparison", label.replace(/\W+/g, "-"))
  mkdirSync(repository, { recursive: true })
  execFileSync("git", ["init", "-q"], { cwd: repository })
  write(repository, files)
  execFileSync("git", ["add", "-A", "-f"], { cwd: repository })
  write(repository, untracked)
  return repository
}

const scan = (name, repository, expect) => check("check-self-comparison.mjs", name, ["--root", repository], expect)

export const cases = () => {
  for (const [label, source, form] of [
    ["the instance of the class", 'same("calls no driver tick", [RELEASE_LOOP_MS, pauses, loopEvents.length, looped.calls.length], [60 * 1000, [60000], 1, looped.calls.length])',
      /tools\/__tests__\/a\.mjs:1: same\(\) compares `looped\.calls\.length` with itself/],
    ["toBe", "expect(total).toBe(total)", /expect\(\)\.toBe compares `total`/],
    ["toEqual", "expect(a.b).toEqual(a.b)", /expect\(\)\.toEqual compares `a\.b`/],
    ["toStrictEqual", "expect(a).toStrictEqual(a)", /expect\(\)\.toStrictEqual compares/],
    ["toMatchObject", "expect(a).toMatchObject(a)", /expect\(\)\.toMatchObject compares/],
    ["a soft expect", "expect.soft(a).toBe(a)", /expect\(\)\.toBe compares/],
    ["a literal", "expect(1).toBe(1)", /compares `1` with itself/],
    ["assert.equal", "assert.equal(a, a)", /assert\.equal compares/],
    ["assert.strictEqual", "assert.strictEqual(a, a)", /assert\.strictEqual compares/],
    ["assert.deepEqual", "assert.deepEqual(a, a)", /assert\.deepEqual compares/],
    ["assert.deepStrictEqual", "assert.deepStrictEqual(a, a, 'why')", /assert\.deepStrictEqual compares/],
    ["the same helper", 'same("n", a, a)', /same\(\) compares `a`/],
    ["a strict equality", 'T("n", values.length === values.length)', /=== compares `values\.length`/],
    ["a loose equality", "const ok = a == a", /== compares `a`/],
    ["a strict inequality", "const ok = a !== a", /!== compares `a`/],
    ["a loose inequality", "const ok = a != a", /!= compares `a`/],
    ["an object property", 'same("n", { k: x.y, j: 1 }, { j: 2, k: x.y })', /compares `x\.y`/],
    ["a shorthand property", 'same("n", { a, b: 1 }, { a: a, b: 2 })', /compares `a`/],
    ["an equal object pair", 'same("n", { k: x.y }, { k: x.y })', /compares `\{ k: x\.y \}`/],
    ["a nested literal", "expect({ k: [p, q] }).toEqual({ k: [r, q] })", /compares `q`/],
    ["a shared literal element", 'same("n", [a, 1], [b, 1])', /compares `1`/],
    ["an element beside a call", 'same("n", [f(1), a], [f(1), a])', /compares `a`/],
    ["a whitespace difference", "expect(a[ 0 ]).toBe(a[0])", /compares `a\[ 0 \]`/],
    ["the json round trip instance", 'same("store-demo-accounts: the response is plain JSON", JSON.parse(JSON.stringify(response)), response)',
      /tools\/__tests__\/a\.mjs:1: same\(\) compares `response` with its own JSON round trip/],
    ["a json round trip on the right", 'same("n", r, JSON.parse(JSON.stringify(r)))', /same\(\) compares `r` with its own JSON round trip/],
    ["a json round trip in an array", 'same("n", [JSON.parse(JSON.stringify(a)), b], [a, c])', /same\(\) compares `a` with its own JSON round trip/],
    ["a json round trip with a replacer", 'same("n", JSON.parse(JSON.stringify(r, null, 2)), r)', /same\(\) compares `r` with its own JSON round trip/],
    ["a json round trip in an object", 'same("n", { k: JSON.parse(JSON.stringify(r.x)) }, { k: r.x })', /same\(\) compares `r\.x` with its own JSON round trip/],
    ["a json round trip with an undefined replacer", 'same("n", JSON.parse(JSON.stringify(r, undefined, 2)), r)', /same\(\) compares `r` with its own JSON round trip/],
    ["a doubled json round trip", 'same("n", JSON.parse(JSON.stringify(JSON.parse(JSON.stringify(r)))), r)', /same\(\) compares `r` with its own JSON round trip/],
  ]) {
    const repository = stageRepository(label, { "tools/__tests__/a.mjs": `${source}\n` })
    scan(`rejects ${label}`, repository, { status: 1, stderr: form })
  }

  for (const path of ["apps/web/page.test.tsx", "apps/web/e2e/flow.ts", "packages/shared/src/test-support/a.cts", "apps/mobile/test-mocks/a.jsx", "a.spec.js"]) {
    const repository = stageRepository(path, { [path]: "\nexport const ok = a === a\n" })
    scan(`reads ${path} as a test file`, repository, { status: 1, stderr: /:2: === compares/ })
  }

  for (const [label, source] of [
    ["calls", 'same("n", [f(1)], [f(1)])'],
    ["different elements", 'same("n", [a], [b])'],
    ["different operands", "const ok = x === y"],
    ["a new expression", "const ok = new A() === new A()"],
    ["an await", "async () => (await a) === (await a)"],
    ["a yield", "function* g() { const ok = (yield a) === (yield a) }"],
    ["an update", "const ok = i++ === i++"],
    ["an assignment", "const ok = (a = b) === (a = b)"],
    ["a tagged template", "const ok = t`x` === t`x`"],
    ["a function", 'same("n", [() => 1], [() => 1])'],
    ["strings that differ by a space", 'same("n", ["a b"], ["ab"])'],
    ["positions that follow a spread", 'same("n", [...a, z], [...b, z])'],
    ["properties that a spread can replace", 'same("n", { k: 1, ...a }, { k: 1, ...b })'],
    ["array holes", 'same("n", [, a], [, b])'],
    ["a fixture string that holds a hit", "const fixture = `same(\"n\", [a], [a]); x === x`"],
    ["a negated matcher", "expect(a).not.toBe(a)"],
    ["a json round trip against another value", 'same("n", JSON.parse(JSON.stringify(a)), b)'],
    ["a json round trip of a call", 'same("n", JSON.parse(JSON.stringify(f())), f())'],
    ["a json round trip in assert.deepEqual", "assert.deepEqual(JSON.parse(JSON.stringify(r)), r)"],
    ["a json round trip in isDeepStrictEqual", 'T("n", isDeepStrictEqual(JSON.parse(JSON.stringify(r)), r))'],
    ["a json round trip in expect().toEqual", "expect(JSON.parse(JSON.stringify(r))).toEqual(r)"],
    ["a stringify of a parse", 'same("n", JSON.stringify(JSON.parse(text)), text)'],
    ["a json round trip with an array replacer", 'same("n", JSON.parse(JSON.stringify(user, PUBLIC_FIELDS)), user)'],
    ["a json round trip with a function replacer", 'same("n", JSON.parse(JSON.stringify(user, (key, value) => value)), user)'],
    ["a json parse with a reviver", 'same("n", JSON.parse(JSON.stringify(r), reviver), r)'],
  ]) {
    const repository = stageRepository(label, { "tools/__tests__/a.mjs": `${source}\n` })
    scan(`accepts ${label}`, repository, { status: 0, stdout: /Self comparison guard passed\. 1 test files/ })
  }

  const unread = stageRepository(
    "unread",
    { "apps/web/page.ts": "export const ok = x === x\n", "node_modules/p/a.test.js": "x === x\n" },
    { "tools/__tests__/untracked.mjs": "x === x\n" },
  )
  scan("reads no production, dependency or untracked file", unread, { status: 0, stdout: /passed\. 0 test files/ })

  const notARepository = join(root, "self-comparison", "not-a-repository")
  mkdirSync(notARepository, { recursive: true })
  scan("reports a read error", notARepository, { status: 2, stderr: /check-self-comparison:/ })
  check("check-self-comparison.mjs", "rejects an unknown argument", ["--nope"], { status: 2, stderr: /Unknown option '--nope'/ })
  check("check-self-comparison.mjs", "prints its usage", ["--help"], { status: 0, stdout: /usage: check-self-comparison\.mjs/ })
}
