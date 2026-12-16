import { RuleTester } from 'eslint'
import parser from '@typescript-eslint/parser'
import { createRequire } from 'node:module'
import { afterAll, describe, it } from 'vitest'

const require = createRequire(import.meta.url)
RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const tester = new RuleTester({
  languageOptions: {
    parser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
})

tester.run('no-state-on-press', require('../no-state-on-press.cjs'), {
  valid: [
    'const pressed = useSharedValue(false); const el = <Pressable onPressIn={() => { pressed.value = true }} onPressOut={() => { pressed.value = false }} />',
    'const press = usePressValue(); const el = <Pressable onPressIn={press.onPressIn} onPressOut={press.onPressOut} />',
    'const [open, setOpen] = useState(false); const el = <Pressable onPress={() => setOpen(true)} onFocus={() => setOpen(true)} onHoverIn={() => setOpen(true)} />',
    'const [scale] = useState(() => new Animated.Value(1)); const animate = (to: number) => scale.setValue(to); const el = <Pressable onPressIn={() => animate(0.96)} onPressOut={() => animate(1)} />',
    'import { setStringAsync } from "expo-clipboard"; const el = <Pressable onPressIn={() => setStringAsync("ok")} />',
    'const setPressedRef = (down: boolean) => { pressedRef.current = down }; const el = <Pressable onPressIn={() => setPressedRef(true)} />',
    'const [first, setSecond] = [1, (v: boolean) => { ref.current = v }]; const el = <Pressable onPressIn={() => setSecond(true)} />',
    'function Forward({ onPressIn, onPressOut }: Props) { const { onPressIn: inner } = { onPressIn }; return <Pressable onPressIn={(e) => { press.onPressIn(); inner?.(e) }} onPressOut={onPressOut} /> }',
    'const handlers = { onPressIn: () => { pressed.value = true }, onPressOut: () => { pressed.value = false }, get onPress() { return noop } }',
    'const el = <Pressable onPressIn={(done) => setTimeout(done, 500)} />',
    'const [open, setOpen] = useState(true); const el = <Pressable onPressOut={() => { sheet.dismiss().then(() => setOpen(false)) }} />',
    'const el = <Pressable onPressIn />',
    'const handlers = { [dynamicKey]: () => {} }; handlers[dynamicKey] = () => {}; other = 1',
    'const make = () => (() => ({})); const [a, b] = make()(); const el = <Pressable onPressIn={() => b()} />',
  ],
  invalid: [
    'const [pressed, setPressed] = useState(false); const el = <Pressable onPressIn={() => setPressed(true)} />',
    'const [pressed, setPressed] = useState(false); const el = <Pressable onPressOut={() => setPressed(false)} />',
    'const [pressed, setPressed] = useState(false); const el = <Pressable onPressIn={() => { if (!disabled) setPressed(true) }} />',
    'const [pressed, setPressed] = React.useState(false); const el = <Pressable onPressOut={function () { setPressed(false) }} />',
    'const [, markPressed] = useState(false); const el = <Pressable onPressIn={() => markPressed(true)} />',
    'import { useState as useLocalState } from "react"; const [p, toggle] = useLocalState(false); const el = <Pressable onPressIn={() => toggle(true)} />',
    'const [state, dispatch] = useReducer(reducer, 0); const el = <Pressable onPressIn={() => dispatch(1)} />',
    'const [flag, setFlag] = useAccountScopedState(false); const el = <Pressable onPressIn={setFlag} />',
    'const [pressed, setPressed] = useState(false); const handlers = { onPressIn: () => setPressed(true) }',
    'const [pressed, setPressed] = useState(false); const handlers = { onPressOut() { setPressed(false) } }',
    'const [pressed, setPressed] = useState(false); const handlers = { "onPressIn": () => { setPressed(true) } }',
    'const [pressed, setPressed] = useState(false); const onPressIn = () => setPressed(true); const handlers = { onPressIn }',
    'const [pressed, setPressed] = useState(false); handlers.onPressIn = () => setPressed(true)',
    'const [pressed, setPressed] = useState(false); handlers["onPressOut"] = () => { setPressed(false) }',
    'const [pressed, setPressed] = useState(false); function handlePressIn() { setPressed(true) } const el = <Pressable onPressIn={handlePressIn} />',
    'const [pressed, setPressed] = useState(false); const handlePressOut = useCallback(() => { setPressed(false) }, []); const el = <Pressable onPressOut={handlePressOut} />',
    'const [pressed, setPressed] = useState(false); const handlePressIn = (() => setPressed(true)) as PressHandler; const el = <Pressable onPressIn={() => handlePressIn()} />',
    'const [pressed, setPressed] = useState(false); const el = <Pressable onPressIn={enabled ? () => setPressed(true) : undefined} />',
    'const [pressed, setPressed] = useState(false); const handler = enabled && (() => setPressed(true)); const el = <Pressable onPressOut={handler} />',
    'const [pressed, setPressed] = useState(false); const el = <Pressable onPressIn={() => forward(setPressed)} />',
    'function usePress(setPressed: (down: boolean) => void) { return { onPressIn: () => setPressed(true) } }',
  ].map((code) => ({ code, errors: [{ messageId: 'noStateOnPress' }] })),
})
