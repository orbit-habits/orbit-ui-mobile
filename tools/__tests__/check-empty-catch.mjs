import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { check, root } from "./_harness.mjs"

const TOOL = "check-empty-catch.mjs"

const write = (repository, files) => {
  for (const [path, content] of Object.entries(files)) {
    const target = join(repository, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

const stageRepository = (label, files, untracked = {}) => {
  const repository = join(root, "empty-catch", label.replace(/\W+/g, "-"))
  mkdirSync(repository, { recursive: true })
  execFileSync("git", ["init", "-q"], { cwd: repository })
  write(repository, files)
  execFileSync("git", ["add", "-A", "-f"], { cwd: repository })
  write(repository, untracked)
  return repository
}

const scan = (name, repository, expect) => check(TOOL, name, ["--root", repository], expect)

export const cases = () => {
  const instance = stageRepository("instance", {
    "tools/lib/store-capture-devices.mjs": `${"\n".repeat(7)}const attempt = (action) => {\n  try {\n    action()\n  } catch {}\n}\n`,
  })
  scan("rejects the instance of the class", instance, { status: 1, stderr: /^tools\/lib\/store-capture-devices\.mjs:11: an empty catch block drops an error/m })

  for (const [label, source, spelling] of [
    ["an empty catch block", "try { a() } catch {}", "catch block"],
    ["a catch block with a binding", "try { a() } catch (error) {\n}", "catch block"],
    ["a catch block of empty statements", "try { a() } catch { ; }", "catch block"],
    ["a catch block with a comment before it", "try { a() } catch /* why */ {}", "catch block"],
    ["an empty arrow handler", "p.catch(() => {})", "\\.catch\\(\\) handler"],
    ["an optional call", "p?.catch(() => {})", "\\.catch\\(\\) handler"],
    ["a parenthesized handler", "p.catch((() => {}))", "\\.catch\\(\\) handler"],
    ["a function handler", "p.catch(function () {})", "\\.catch\\(\\) handler"],
    ["a bare return", "p.catch(() => { return })", "\\.catch\\(\\) handler"],
    ["a return of undefined", "p.catch(async () => { return undefined })", "\\.catch\\(\\) handler"],
    ["an undefined body", "p.catch(() => undefined)", "\\.catch\\(\\) handler"],
    ["a void body", "p.catch((error) => void 0)", "\\.catch\\(\\) handler"],
    ["a second argument of then", "p.then(done, () => {})", "\\.then\\(\\) handler"],
    ["a comment on the line above", "// why\np.catch(() => {})", "\\.catch\\(\\) handler"],
    ["a string that looks like a comment", "p.catch((url = \"//a\") => {})", "\\.catch\\(\\) handler"],
  ]) {
    const repository = stageRepository(label, { "a.ts": `${source}\n` })
    const line = source.startsWith("//") ? 2 : 1
    scan(`rejects ${label}`, repository, { status: 1, stderr: new RegExp(`^Dropped errors: 1\\..*\\na\\.ts:${line}: an empty ${spelling} drops an error`) })
  }

  const extensions = ["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts"]
  const every = stageRepository("every extension", Object.fromEntries(extensions.map((extension) => [`src/a.${extension}`, "\np.catch(() => {})\n"])))
  scan("reads each script extension and gives the line", every, { status: 1, stderr: new RegExp(`^Dropped errors: 8\\.[\\s\\S]*src/a\\.cjs:2:[\\s\\S]*src/a\\.tsx:2:`) })

  for (const [label, source] of [
    ["a comment in a catch block", "try { a() } catch {\n  // why\n}"],
    ["a block comment in a catch block", "try { a() } catch { /* why */ }"],
    ["a comment in an arrow handler", "p.catch(() => { /* why */ })"],
    ["a comment in a function handler", "p.catch(function () {\n  // why\n})"],
    ["a comment in a return handler", "p.catch(() => { return /* why */ })"],
    ["a comment before an undefined body", "p.catch(() => /* why */ undefined)"],
    ["a comment before a void body", "p.catch(() => /* why */ void 0)"],
    ["a comment in a then handler", "p.then(done, () => { /* why */ })"],
    ["a null fallback", "p.catch(() => null)"],
    ["a false fallback", "p.catch(() => false)"],
    ["a list fallback", "p.catch(() => [])"],
    ["a returned fallback", "function f() { try { return a() } catch { return fallback } }"],
    ["a statement in a catch block", "try { a() } catch { failed = true }"],
    ["a void call", "p.catch((error) => void report(error))"],
    ["a named handler", "p.catch(handle)"],
    ["an empty first argument of then", "p.then(() => {})"],
    ["a spelling inside a string", "const script = \"try{a()}catch{};p.catch(() => {})\""],
  ]) {
    const repository = stageRepository(label, { "a.ts": `${source}\n` })
    scan(`accepts ${label}`, repository, { status: 0, stdout: /Empty catch guard passed\. 1 script files/ })
  }

  const unread = stageRepository("unread", { "a.md": "p.catch(() => {})\n" }, { "untracked.mjs": "p.catch(() => {})\n" })
  scan("reads no untracked file and no file that is not a script", unread, { status: 0, stdout: /passed\. 0 script files/ })

  const notARepository = join(root, "empty-catch", "not-a-repository")
  mkdirSync(notARepository, { recursive: true })
  scan("reports a read error", notARepository, { status: 2, stderr: /check-empty-catch:/ })
  check(TOOL, "rejects an unknown argument", ["--nope"], { status: 2, stderr: /Unknown option '--nope'/ })
  check(TOOL, "prints its usage", ["--help"], { status: 0, stdout: /usage: check-empty-catch\.mjs/ })
}
