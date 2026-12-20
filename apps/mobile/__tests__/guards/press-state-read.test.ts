import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const mobileRoot = path.resolve(__dirname, '../..')
const SKIPPED_DIRECTORIES = new Set(['__tests__', 'android', 'coverage', 'dist', 'ios', 'node_modules', 'test-mocks', 'test-support'])
const PRIMITIVES = new Set(['components/ui/inset-focus-pressable.tsx', 'components/ui/motion-pressable.tsx'])
const PRESS_MODULES = new Set(['react-native', 'react-native-gesture-handler'])
const TAP_CALLBACKS = new Set(['onBegin', 'onFinalize'])
const PAINTED_SLOTS = ['style', 'children']
type PressElement = ts.JsxOpeningElement | ts.JsxSelfClosingElement
const isPressElement = (node: ts.Node): node is PressElement => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) || entry.name.startsWith('.') ? [] : sourceFiles(file)
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [file] : []
  })
}

function parse(sources: ReadonlyMap<string, string>) {
  const options: ts.CompilerOptions = { jsx: ts.JsxEmit.Preserve, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest }
  const files = new Map([...sources].map(([name, text]) => [name, ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)]))
  const host: ts.CompilerHost = { ...ts.createCompilerHost(options), getSourceFile: (name) => files.get(name), fileExists: (name) => files.has(name), readFile: (name) => sources.get(name) }
  return { files: [...files.values()], checker: ts.createProgram([...files.keys()], options, host).getTypeChecker() }
}

// WHY: React Native `Pressable` keeps `pressed` in state for any function `style` or child, read or not, so the guard fails every one https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/Libraries/Components/Pressable/Pressable.js
function findRenderBoundPress(sources: ReadonlyMap<string, string>): string[] {
  const { files, checker } = parse(sources)
  const found: string[] = []

  function declarationOf(node: ts.Node): ts.Declaration | undefined {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node)
    return symbol?.declarations?.[0]
  }

  function importedName(node: ts.Node): string | undefined {
    if (ts.isPropertyAccessExpression(node)) {
      const namespace = declarationOf(node.expression)
      const fromPressModule = namespace && ts.isNamespaceImport(namespace)
        && PRESS_MODULES.has((namespace.parent.parent.moduleSpecifier as ts.StringLiteral).text)
      return fromPressModule ? node.name.text : undefined
    }
    const declaration = ts.isIdentifier(node) ? declarationOf(node) : undefined
    if (!declaration || !ts.isImportSpecifier(declaration)) return undefined
    return PRESS_MODULES.has(moduleOf(declaration)) ? (declaration.propertyName ?? declaration.name).text : undefined
  }

  function moduleOf(specifier: ts.ImportSpecifier): string {
    return (specifier.parent.parent.parent.moduleSpecifier as ts.StringLiteral).text
  }

  function isNativePressable(node: ts.Node): boolean {
    if (importedName(node) === 'Pressable') return true
    const declaration = ts.isIdentifier(node) ? declarationOf(node) : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer) return false
    const value = declaration.initializer
    if (!ts.isCallExpression(value)) return isNativePressable(value)
    const [wrapped] = value.arguments
    return value.expression.getText().endsWith('createAnimatedComponent') && wrapped !== undefined && isNativePressable(wrapped)
  }

  function returnsOf(body: ts.ConciseBody): ts.Expression[] {
    if (!ts.isBlock(body)) return [body]
    const returned: ts.Expression[] = []
    const visit = (node: ts.Node) => {
      if (ts.isReturnStatement(node) && node.expression) returned.push(node.expression)
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit)
    }
    ts.forEachChild(body, visit)
    return returned
  }

  function localFunction(node: ts.Node): ts.FunctionLikeDeclaration | undefined {
    const declaration = ts.isIdentifier(node) ? declarationOf(node) : undefined
    const value = declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : declaration
    return value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value) || ts.isFunctionDeclaration(value)) ? value : undefined
  }

  function returnsFunction(body: ts.ConciseBody | undefined, seen: Set<ts.Node>): boolean {
    return body !== undefined && returnsOf(body).some((value) => isFunction(value, seen))
  }

  function callGivesFunction(node: ts.CallExpression, seen: Set<ts.Node>): boolean {
    const callee = node.expression.getText()
    if (/(^|\.)useCallback$/.test(callee)) return true
    if (!/(^|\.)useMemo$/.test(callee)) return returnsFunction(localFunction(node.expression)?.body, seen)
    const [factory] = node.arguments
    return Boolean(factory && ts.isArrowFunction(factory) && returnsFunction(factory.body, seen))
  }

  function isFunction(node: ts.Expression, seen = new Set<ts.Node>()): boolean {
    if (seen.has(node)) return false
    seen.add(node)
    const next = (value: ts.Expression) => isFunction(value, seen)
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return true
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) return next(node.expression)
    if (ts.isConditionalExpression(node)) return next(node.whenTrue) || next(node.whenFalse)
    if (ts.isBinaryExpression(node)) return next(node.left) || next(node.right)
    if (ts.isCallExpression(node)) return callGivesFunction(node, seen)
    if (!ts.isIdentifier(node)) return false
    if (localFunction(node)) return true
    const declaration = declarationOf(node)
    return Boolean(declaration && ts.isVariableDeclaration(declaration) && declaration.initializer && next(declaration.initializer))
  }

  function isStateSetter(declaration: ts.Declaration): boolean {
    if (!ts.isBindingElement(declaration) || !ts.isArrayBindingPattern(declaration.parent)) return false
    const { initializer } = declaration.parent.parent
    return declaration.parent.elements.indexOf(declaration) === 1 && initializer !== undefined && ts.isCallExpression(initializer)
      && /(^|\.)use\w*(State|Reducer)$/.test(initializer.expression.getText())
  }

  function reachesStateSetter(node: ts.Node, seen = new Set<ts.Node>()): boolean {
    const declaration = ts.isIdentifier(node) ? declarationOf(node) : undefined
    if (declaration && !seen.has(declaration)) {
      seen.add(declaration)
      if (isStateSetter(declaration)) return true
      const local = ts.isVariableDeclaration(declaration) ? declaration.initializer : ts.isFunctionDeclaration(declaration) ? declaration.body : undefined
      if (local && reachesStateSetter(local, seen)) return true
    }
    return ts.forEachChild(node, (child) => reachesStateSetter(child, seen) || undefined) ?? false
  }

  function isTapGesture(node: ts.Expression): boolean {
    if (ts.isIdentifier(node)) {
      const declaration = declarationOf(node)
      return Boolean(declaration && ts.isVariableDeclaration(declaration) && declaration.initializer && isTapGesture(declaration.initializer))
    }
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false
    const { expression: target, name } = node.expression
    return (name.text === 'Tap' && importedName(target) === 'Gesture') || isTapGesture(target)
  }

  function tapCallbacks(node: ts.CallExpression): ts.Node[] {
    const [first] = node.arguments
    if (importedName(node.expression) === 'useTapGesture') {
      if (!first || !ts.isObjectLiteralExpression(first)) return []
      return first.properties.filter((property) => property.name !== undefined && TAP_CALLBACKS.has(property.name.getText()))
        .map((property) => ts.isPropertyAssignment(property) ? property.initializer : ts.isShorthandPropertyAssignment(property) ? property.name : property)
    }
    const builder = ts.isPropertyAccessExpression(node.expression) && TAP_CALLBACKS.has(node.expression.name.text) && isTapGesture(node.expression.expression)
    return builder && first ? [first] : []
  }

  function passedValues(node: PressElement) {
    const attributes = node.attributes.properties.filter(ts.isJsxAttribute)
      .flatMap(({ name, initializer }) => initializer && ts.isJsxExpression(initializer) ? [{ slot: name.getText(), value: initializer.expression }] : [])
    const children = ts.isJsxOpeningElement(node) ? node.parent.children.filter(ts.isJsxExpression) : []
    return [...attributes, ...children.map((child) => ({ slot: 'children', value: child.expression }))]
  }

  function componentOf(tag: ts.Node): ts.FunctionLikeDeclaration | undefined {
    const declaration = ts.isIdentifier(tag) ? declarationOf(tag) : undefined
    if (!declaration || !ts.isImportSpecifier(declaration)) return localFunction(tag)
    const module = moduleOf(declaration)
    const base = module.startsWith('@/') ? module.slice(1) : path.posix.join(path.posix.dirname(declaration.getSourceFile().fileName), module)
    const source = ['.tsx', '.ts', '/index.tsx', '/index.ts'].map((end) => files.find((file) => file.fileName === base + end)).find(Boolean)
    const exports = source && checker.getSymbolAtLocation(source)
    const imported = (declaration.propertyName ?? declaration.name).text
    const exported = exports && checker.getExportsOfModule(exports).find((symbol) => symbol.name === imported)?.declarations?.[0]
    const name = exported && ts.getNameOfDeclaration(exported)
    return name && localFunction(name)
  }

  function propBinding(node: ts.Expression, props: ts.ParameterDeclaration): ts.BindingElement | undefined {
    const declaration = ts.isIdentifier(node) ? declarationOf(node) : undefined
    return declaration && ts.isBindingElement(declaration) && declaration.parent.parent === props ? declaration : undefined
  }

  function spreadProps(node: PressElement, props: ts.ParameterDeclaration): string[] {
    const carries = node.attributes.properties.filter(ts.isJsxSpreadAttribute).some(({ expression }) =>
      (ts.isIdentifier(expression) && declarationOf(expression) === props) || propBinding(expression, props)?.dotDotDotToken !== undefined)
    if (!carries) return []
    const taken = ts.isObjectBindingPattern(props.name) ? props.name.elements.filter((element) => !element.dotDotDotToken).map((element) => (element.propertyName ?? element.name).getText()) : []
    return PAINTED_SLOTS.filter((slot) => !taken.includes(slot))
  }

  function namedProps(node: PressElement, props: ts.ParameterDeclaration): string[] {
    return passedValues(node).flatMap(({ slot, value }) => {
      const binding = value && PAINTED_SLOTS.includes(slot) ? propBinding(value, props) : undefined
      return binding ? [(binding.propertyName ?? binding.name).getText()] : []
    })
  }

  function forwardedProps(component: ts.FunctionLikeDeclaration): ReadonlySet<string> {
    const forwarded: string[] = []
    const [props] = component.parameters
    const visit = (node: ts.Node) => {
      if (props && isPressElement(node) && isNativePressable(node.tagName)) forwarded.push(...spreadProps(node, props), ...namedProps(node, props))
      ts.forEachChild(node, visit)
    }
    visit(component)
    return new Set(forwarded)
  }

  function problemsOf(node: ts.Node): readonly (readonly [ts.Node, string])[] {
    if (ts.isCallExpression(node)) {
      return tapCallbacks(node).filter((callback) => reachesStateSetter(callback)).map((callback) => [callback, 'React state setter in a tap gesture'])
    }
    if (!isPressElement(node)) return []
    const native = isNativePressable(node.tagName)
    const component = native ? undefined : componentOf(node.tagName)
    const painted = component ? forwardedProps(component) : new Set(native ? PAINTED_SLOTS : [])
    return passedValues(node).flatMap(({ slot, value }) => painted.has(slot) && value && isFunction(value) ? [[value, `function ${slot} on a native Pressable`] as const] : [])
  }

  for (const file of files) {
    const visit = (node: ts.Node) => {
      for (const [at, problem] of problemsOf(node)) found.push(`${file.fileName}:${file.getLineAndCharacterOfPosition(at.getStart()).line + 1} ${problem}`)
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return found
}

const probe = (body: string) => new Map([['/probe.tsx', `import { useState } from 'react'
import { Pressable, Pressable as Native, Animated, View } from 'react-native'
import * as ReactNative from 'react-native'
import { Gesture, Pressable as GesturePressable, useTapGesture } from 'react-native-gesture-handler'
import { MotionPressable } from '@/components/ui/motion-pressable'
export function Probe(props) {
  const [held, setHeld] = useState(false)
  ${body}
}
`]])

describe('press looks that wait for a React render', () => {
  it('finds none in the mobile sources', () => {
    const sources = new Map(sourceFiles(mobileRoot)
      .map((file) => [path.relative(mobileRoot, file), file] as const)
      .filter(([name]) => !PRIMITIVES.has(name))
      .map(([name, file]) => [`/${name}`, readFileSync(file, 'utf8')]))
    expect(sources.has('/components/search/search-results.tsx')).toBe(true)
    expect(findRenderBoundPress(sources)).toEqual([])
  }, 60_000)

  it('fails a style function on an imported wrapper', () => {
    const sources = new Map([
      ['/components/tray.tsx', "import { Pressable } from 'react-native'\nexport function Tray(props) { return <Pressable {...props} /> }\n"],
      ['/probe.tsx', "import { Tray } from '@/components/tray'\nexport const Probe = () => <Tray style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />\n"],
    ])
    expect(findRenderBoundPress(sources)).toEqual(['/probe.tsx:2 function style on a native Pressable'])
  })

  it.each([
    ['a style function', 'return <Pressable style={({ pressed }) => [pressed ? { opacity: 0.5 } : null]} />'],
    ['a function child', 'return <Pressable>{({ pressed }) => <View accessibilityState={{ selected: pressed }} />}</Pressable>'],
    ['a child that spreads its state', 'return <Pressable>{(state) => <View {...state} />}</Pressable>'],
    ['a child that forwards its state', 'return <Pressable children={(state) => props.render(state)} />'],
    ['an alias', 'return <Native style={(state) => ({ opacity: state.pressed ? 0.5 : 1 })} />'],
    ['a namespace import', 'return <ReactNative.Pressable style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />'],
    ['an animated wrapper', 'const Wrapped = Animated.createAnimatedComponent(Pressable)\n  return <Wrapped style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />'],
    ['the gesture handler Pressable', 'return <GesturePressable style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />'],
    ['a named function', 'const paint = ({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })\n  return <Pressable style={props.flat ? undefined : paint} />'],
    ['a function factory', 'const paint = (rest) => ({ pressed }) => ({ opacity: pressed ? 0.5 : rest })\n  return <Pressable style={paint(1)} />'],
    ['a wrapper that spreads its props', 'function Tray({ disabled, ...rest }) { return <GesturePressable {...rest} disabled={disabled} /> }\n  return <Tray style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />'],
    ['a wrapper that passes its child on', 'const Tray = ({ children: face }) => <Pressable>{face}</Pressable>\n  return <Tray>{({ pressed }) => <View accessibilityState={{ selected: pressed }} />}</Tray>'],
    ['a setter in a tap onBegin', 'useTapGesture({ onBegin: () => setHeld(true) })'],
    ['a setter behind a helper in a tap onFinalize', 'function hold() { setHeld(false) }\n  useTapGesture({ onFinalize: hold })'],
    ['a setter in a built tap gesture', 'Gesture.Tap().runOnJS(true).onBegin(() => setHeld(true))'],
  ])('fails %s', (_, body) => {
    expect(findRenderBoundPress(probe(body))).toHaveLength(1)
  })

  it.each([
    ['a plain style and child', 'return <Pressable style={[{ opacity: 1 }, props.style]}><View /></Pressable>'],
    ['a shared primitive with a style function', 'return <MotionPressable style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />'],
    ['a wrapper that calls its function child itself', 'const Row = ({ children, ...rest }) => <Pressable {...rest}>{children(props.press)}</Pressable>\n  return <Row>{(press) => <View />}</Row>'],
    ['a tap gesture that writes a shared value', 'useTapGesture({ onBegin: () => { props.held.value = true } })'],
    ['a hover gesture that sets state', 'Gesture.Hover().onBegin(() => setHeld(true))'],
  ])('passes %s', (_, body) => {
    expect(findRenderBoundPress(probe(body))).toEqual([])
  })
})
