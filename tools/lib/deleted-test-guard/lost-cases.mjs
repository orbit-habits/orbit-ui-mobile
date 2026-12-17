/** Keeps the test cases that hold a lost line and skips the others, so a base run proves only what the lost cases prove. */

const CASES = new Set(["it", "test"])
const SUITES = new Set(["describe", "suite"])

/**
 * The text of the test file `file` in which each case with no line of `lines` is skipped. A lost line outside every case (a mock, a hook,
 * a helper) keeps each case of the smallest `describe` around it, or of the file. It skips only the cases that the text writes: a case
 * that an imported helper registers stays. `.skip` follows the first name of the call (`it.skip.each(...)`), so no line moves.
 */
export const onlyCases = async (text, lines, file) => {
  // The plan runs with no install and imports this module through coverage.mjs, so the parser loads here.
  const { default: ts } = await import("typescript")
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1
  const cases = []
  const suites = [{ start: 1, end: Infinity }]
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length > 1) {
      let name = node.expression
      while (!ts.isIdentifier(name) && (name.expression ?? name.tag) !== undefined) name = name.expression ?? name.tag
      const entry = { start: lineOf(node.getStart()), end: lineOf(node.end), at: name.end }
      if (CASES.has(name.text)) return void cases.push(entry)
      if (SUITES.has(name.text)) suites.push(entry)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  const holds = ({ start, end }, line) => start <= line && line <= end
  const kept = lines.map((line) => cases.find((entry) => holds(entry, line)) ?? suites.filter((entry) => holds(entry, line)).sort((first, second) => second.start - first.start)[0])
  const skipped = cases.filter((entry) => !kept.some((place) => place.start <= entry.start && entry.end <= place.end))
  return skipped.sort((first, second) => second.at - first.at).reduce((result, { at }) => `${result.slice(0, at)}.skip${result.slice(at)}`, text)
}
