import { RuleTester } from 'eslint'
import parser from '@typescript-eslint/parser'
import { createRequire } from 'node:module'
import { afterAll, describe, it } from 'vitest'

const require = createRequire(import.meta.url)
RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const tester = new RuleTester({ languageOptions: { parser, ecmaVersion: 2022, sourceType: 'module' } })

tester.run('no-state-in-animation-frame', require('../no-state-in-animation-frame.cjs'), {
  valid: [
    'requestAnimationFrame(() => svg.setAttribute("d", "M0 0"))',
    'runOrbitLoopClock(globalThis, 0, (time) => { clock.value = time })',
    'runOrbitReadClock(globalThis, (time) => { ref.current?.setAttribute("transform", String(time)) })',
    'const [now, setNow] = useState(0); setInterval(() => setNow(Date.now()), 100)',
    'const PROBE_MS = 250; const [on, setOn] = useState(true); setInterval(() => setOn(false), PROBE_MS)',
    'const [open, setOpen] = useState(true); requestAnimationFrame(() => { panel.animate([], 150).finished.then(() => setOpen(false)) })',
    'requestAnimationFrame((done) => setTimeout(done, 8))',
    'import { setStatusBarStyle } from "expo-status-bar"; requestAnimationFrame(() => setStatusBarStyle("dark"))',
  ],
  invalid: [
    'const [clock, setClock] = useState(0); requestAnimationFrame(() => setClock(1))',
    'const [on, select] = useState(false); requestAnimationFrame(() => select(true))',
    'const [state, dispatch] = useReducer(reducer, 0); window.requestAnimationFrame(() => dispatch(1))',
    'const [flag, setFlag] = useAccountScopedState(false); requestAnimationFrame(setFlag)',
    'const [clock, setClock] = useState(0); runOrbitLoopClock(globalThis, 0, (time) => setClock(time))',
    'const [clock, setClock] = useState(0); runOrbitReadClock(globalThis, setClock)',
    'import { runOrbitLoopClock as runLoop } from "@orbit/shared/utils"; const [c, setC] = useState(0); runLoop(globalThis, 0, (t) => setC(t))',
    'const [tick, setTick] = useState(0); setInterval(() => setTick((n) => n + 1), 33)',
    'const [tick, setTick] = useState(0); setInterval(() => setTick(1), 1000 / 60)',
    'const FRAME_MS = 16; const [tick, setTick] = useState(0); globalThis.setInterval(() => setTick(1), FRAME_MS)',
    'const [clock, setClock] = useState(0); requestAnimationFrame((now) => advance(now, setClock))',
    'const [mode, setMode] = useState("keyboard"); const restore = () => setMode("pointer"); requestAnimationFrame(restore)',
    'const [space, setSpace] = useState(0); const refresh = useCallback(() => setSpace(12), []); requestAnimationFrame(() => refresh())',
    'function useTick(setTick) { requestAnimationFrame(() => setTick(1)) }',
  ].map((code) => ({ code, errors: [{ messageId: 'noStateInFrame' }] })),
})
