import { RuleTester } from 'eslint'
import tsParser from '@typescript-eslint/parser'
import { afterAll, describe, it } from 'vitest'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import webEslintConfig from '../../apps/web/eslint.config.mjs'

const require = createRequire(import.meta.url)
const mobileEslintConfig = require('../../apps/mobile/eslint.config.js')

RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
      tsconfigRootDir: dirname(fileURLToPath(import.meta.url)),
    },
  },
})

const rule = (name) => require(`../${name}.cjs`)

const maxButtonWordsOptionsFrom = (config, platform) => {
  const registration = config
    .flat()
    .map((entry) => entry?.rules?.['local/max-button-words'])
    .find((configuredRule) => Array.isArray(configuredRule) && configuredRule[0] === 'error')
  if (!registration?.[1]) throw new Error(`${platform} must register local/max-button-words at error`)
  return [{
    ...registration[1],
    localePaths: {
      en: join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'button-words-en.json'),
      'pt-BR': join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'button-words-pt-BR.json'),
    },
  }]
}

const webMaxButtonWordsOptions = maxButtonWordsOptionsFrom(webEslintConfig, 'web')
const mobileMaxButtonWordsOptions = maxButtonWordsOptionsFrom(mobileEslintConfig, 'mobile')
const maxButtonWordsOptions = webMaxButtonWordsOptions

const maxWordsError = (control, label, locale, count, limit = 2) => ({
  messageId: 'tooManyWords',
  data: { control, label, locale, count: String(count), limit: String(limit) },
})

ruleTester.run('no-decorative-glow', rule('no-decorative-glow'), {
  valid: [
    '<PillButton glow={false}>Save</PillButton>',
    'const ring = "shadow-[inset_0_0_0_1.5px_var(--primary)]"',
    '<div className="shadow-sm" />',
    // The sanctioned shadows are pure greyscale occlusion (DESIGN.md "Shape, shadow, motion, icons"), so a
    // hue is what separates a shadow from a glow - not which token produced it.
    'const shadow = { boxShadow: "0 1px 2px rgba(0,0,0,0.2)" }',
    'const sh2 = { boxShadow: "0 4px 16px rgba(0,0,0,.28)" }',
    'const sh3 = { boxShadow: "0 12px 40px rgba(0,0,0,.45)" }',
    // A ring or hairline has ZERO blur, so it can never glow even carrying a hue.
    'const hairline = { boxShadow: "0 0 0 0.5px rgba(255,255,255,0.06)" }',
    'const colorFirstOcclusion = { boxShadow: "rgba(0,0,0,0.3) 0 4px 16px" }',
    'const ringed = { boxShadow: "0 0 0 6px var(--bg)" }',
    'const insetAccent = { boxShadow: "inset 0 0 8px var(--primary)" }',
  ],
  invalid: [
    { code: 'const c = "shadow-[var(--primary-glow)]"', errors: [{ messageId: 'noGlowToken' }] },
    { code: '<div style={{ boxShadow: "var(--primary-glow)" }} />', errors: [{ messageId: 'noGlowToken' }] },
    { code: '<PillButton glow>Save</PillButton>', errors: [{ messageId: 'noGlowProp' }] },
    { code: 'const s = [styles.fab, primaryGlow(tokens)]', errors: [{ messageId: 'noGlowToken' }] },
    {
      code: '<div className="shadow-[0_8px_28px_rgba(var(--primary-rgb),0.45)]" />',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
    {
      code: '<div style={{ boxShadow: "0 0 60px color-mix(in srgb, var(--status-frozen) 40%, transparent)" }} />',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
    // Shadow properties are read in ANY object now, not only a JSX `style`
    // attribute, so the entire mobile StyleSheet surface is no longer invisible.
    {
      code: 'const styles = StyleSheet.create({ orb: { boxShadow: "0 0 40px rgba(134,89,234,0.5)" } })',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
    {
      code: 'const s = { boxShadow: "rgba(134,89,234,0.5) 0 0 40px" }',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
    {
      code: 'const s = { boxShadow: "color-mix(in srgb, var(--status-frozen) 40%, transparent) 0 0 60px" }',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
    {
      code: 'const glow = { boxShadow: "0 0 24px #8659EA" }',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
    {
      code: 'const named = { boxShadow: "0 0 30px violet" }',
      errors: [{ messageId: 'noHandRolledGlow' }],
    },
  ],
})

ruleTester.run('no-raw-gradient', rule('no-raw-gradient'), {
  valid: [
    '<div className="bg-[var(--bg-elev)]" />',
    'const mask = { maskImage: "radial-gradient(transparent 58%, black 60%)" }',
    'const pane = { backgroundColor: "var(--bg)", backgroundImage: "linear-gradient(var(--bg-card), var(--bg-card))" }',
    '<div className="from-left to-right" />',
  ],
  invalid: [
    { code: 'const c = "var(--gradient-header)"', errors: [{ messageId: 'noGradientToken' }] },
    { code: 'const s = { background: "linear-gradient(180deg, #22094f, transparent)" }', errors: [{ messageId: 'noGradientFunction' }] },
    { code: 'const pane = { backgroundImage: "linear-gradient(var(--bg-card), var(--bg-card))" }', errors: [{ messageId: 'noGradientFunction' }] },
    { code: 'const pane = { backgroundColor: "var(--bg-card)", backgroundImage: "linear-gradient(var(--bg-card), var(--bg-card))" }', errors: [{ messageId: 'noGradientFunction' }] },
    { code: '<div className="bg-gradient-to-b from-black" />', errors: [{ messageId: 'noGradientClass' }] },
    { code: '<LinearGradient colors={c} />', errors: [{ messageId: 'noGradientElement' }] },
    { code: '<linearGradient id="wash" />', errors: [{ messageId: 'noGradientElement' }] },
    { code: '<radialGradient id="wash" />', errors: [{ messageId: 'noGradientElement' }] },
    { code: 'import { LinearGradient } from "expo-linear-gradient"', errors: [{ messageId: 'noGradientImport' }] },
  ],
})

ruleTester.run('no-gradient-text', rule('no-gradient-text'), {
  valid: [
    '<h1 className="bg-clip-text bg-[var(--primary)]" />',
    '<div className="bg-gradient-to-r from-a to-b" />',
  ],
  invalid: [
    { code: '<h1 className="bg-gradient-to-r from-a to-b bg-clip-text text-transparent" />', errors: [{ messageId: 'noGradientText' }] },
  ],
})

ruleTester.run('no-side-stripe-border', rule('no-side-stripe-border'), {
  valid: [
    '<div className="border-l border-[var(--hairline)]" />',
    '<div className="border-l-4" />',
    '<View style={{ borderLeftWidth: 1, borderLeftColor: t.hairline }} />',
  ],
  invalid: [
    { code: '<div className="border-l-4 border-[var(--primary)]" />', errors: [{ messageId: 'noSideStripe' }] },
    { code: '<View style={{ borderLeftWidth: 4, borderLeftColor: t.primary }} />', errors: [{ messageId: 'noSideStripe' }] },
  ],
})

ruleTester.run('no-fullbleed-button', rule('no-fullbleed-button'), {
  valid: [
    '<PillButton>Save</PillButton>',
    '<PillButton fullWidth={false}>Save</PillButton>',
    // No pill radius: a full-width row / menu item / card button is legitimate layout, not a CTA.
    '<button className="w-full flex items-center">Row</button>',
    // A pill with no width utility hugs its content - nothing to flag.
    '<PillButton className="rounded-full px-6">Save</PillButton>',
    // flagFullWidthProp:false (the web config) leaves the prop unflagged, since the web
    // PillButton self-caps fullWidth at the desktop breakpoint; the className vector still applies.
    { code: '<PillButton fullWidth>Save</PillButton>', options: [{ flagFullWidthProp: false }] },
  ],
  invalid: [
    // flagFullWidthProp defaults ON (the mobile config, no desktop self-cap): a bare fullWidth is flagged.
    { code: '<PillButton fullWidth>Save</PillButton>', errors: [{ messageId: 'noFullWidthProp' }] },
    { code: '<PillButton fullWidth={true}>Save</PillButton>', errors: [{ messageId: 'noFullWidthProp' }] },
    // The raw uncapped-pill vector: a pill radius combined with a full-width utility.
    { code: '<button className="rounded-full w-full">Save</button>', errors: [{ messageId: 'noFullWidthClass' }] },
    { code: '<PillButton className="rounded-full flex-1">Save</PillButton>', errors: [{ messageId: 'noFullWidthClass' }] },
    // The className vector is flagged independently of the prop option.
    {
      code: '<button className="rounded-full w-full">Save</button>',
      options: [{ flagFullWidthProp: false }],
      errors: [{ messageId: 'noFullWidthClass' }],
    },
  ],
})

ruleTester.run('no-overshoot-easing', rule('no-overshoot-easing'), {
  valid: [
    'const e = "cubic-bezier(0.2, 0, 0, 1)"',
    'const e = "cubic-bezier(0.4, 0, 0.2, 1)"',
    'const e = [0.2, 0, 0, 1] as MotionBezier',
    'const e = [0.2, 0, 0, 1]',
    'const days = [16, 17, 18, 19]',
    'const values = [-0.1, 1.56, 0.64, 1]',
    'const values = [1.1, 1.56, 0.64, 1]',
    'const values = [0.34, 1.56, -0.1, 1]',
    'const values = [0.34, 1.56, 1.1, 1]',
    'const values = [16, 17, 18, 19] as const',
    'const values = [16, 17, 18, 19] as CalendarDays',
    'const e = [-1, 0, 2, 1] as MotionBezier',
    '<motion.div transition={{ ease: [0.16, 1, 0.3, 1] }} />',
    'Easing.bezier(0.4, 0, 1, 1)',
    'Easing.bezier(...easings.smooth)',
    'const e = [0.2, y1, 0, 1]',
    'const e = [0.2, , 0, 1]',
    'const e = [0.2, 2, 0]',
    'const e = [0.2, 2, 0, 1, 0]',
    'const e = ["0.2", "2", "0", "1"]',
    'const e = [0.2, ...controls, 0, 1]',
    'const e = [-1, 0, 2, 1]',
    'Animated.spring(value, { toValue: 1, damping: 26 })',
    '<motion.div initial={{ opacity: 0, scale: 0.25, filter: "blur(4px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} transition={{ bounce: 0 }} />',
  ],
  invalid: [
    { code: 'const emphasize = [0.34, 1.56, 0.64, 1] as MotionBezier', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [0.34, 1.56, 0.64, 1]', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [0, 1.56, 1, 1]', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [1, 0, 0, -0.5]', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [-1, 1.56, 2, 1] as MotionBezier', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [2, 0, -1, -0.5] as MotionBezier', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = "cubic-bezier(-1, 1.56, 2, 1)"', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'Easing.bezier(-1, 1.56, 2, 1)', errors: [{ messageId: 'noOvershoot' }] },
    { code: '<motion.div transition={{ ease: [0.34, 1.56, 0.64, 1] }} />', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [0.5, -0.5, 0.5, 1] as const', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [0.5, 0, 0.5, -0.5]', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = [0.5, 0, 0.5, +1.5]', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'Easing.bezier(0.34, 1.56, 0.64, 1)', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'Easing.bezier(0.5, 0, 0.5, -0.5)', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'Easing.bezier(...[0.34, 1.56, 0.64, 1])', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = `cubic-bezier(0.5, 0, 0.5, 1.5)`', errors: [{ messageId: 'noOvershoot' }] },
    { code: '<div className="ease-[cubic-bezier(0.34,_1.56,_0.64,_1)]" />', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = "cubic-bezier(0.34, 1.56, 0.64, 1)"', errors: [{ messageId: 'noOvershoot' }] },
    { code: 'const e = "cubic-bezier(0.5, -0.5, 0.5, 1)"', errors: [{ messageId: 'noOvershoot' }] },
  ],
})

ruleTester.run('no-space-x-y', rule('no-space-x-y'), {
  valid: ['<div className="flex gap-3" />', '<div className="space-between" />'],
  invalid: [{ code: '<div className="space-y-3" />', errors: [{ messageId: 'noSpaceUtility' }] }],
})

ruleTester.run('no-arbitrary-zindex', rule('no-arbitrary-zindex'), {
  valid: [
    '<div className="relative z-[1]" />',
    '<div className="sticky top-0 z-[3]" />',
    '<div className="z-40" />',
    '<div className="z-modal" />',
    '<div className="z-tour-spotlight" />',
    'const s = { zIndex: 2 }',
    'const s = { zIndex: -1 }',
    'const s = { zIndex: zLayers.modal }',
    'const s = { elevation: 12 }',
    'const s = StyleSheet.create({ overlay: { zIndex: zLayers.toast } })',
  ],
  invalid: [
    { code: '<div className="z-[9999]" />', errors: [{ messageId: 'arbitraryClass' }] },
    { code: '<div className="fixed inset-0 z-[10003]" />', errors: [{ messageId: 'arbitraryClass' }] },
    { code: '<div style={{ zIndex: 9999 }} />', errors: [{ messageId: 'rawZIndex' }] },
    { code: 'const s = StyleSheet.create({ overlay: { zIndex: 10000 } })', errors: [{ messageId: 'rawZIndex' }] },
  ],
})

ruleTester.run('no-dynamic-tailwind-class', rule('no-dynamic-tailwind-class'), {
  valid: [
    '<div className={`flex ${isActive ? "bg-red-500" : "bg-blue-500"}`} />',
    '<div className={`${animateEntry ? "animate-msg-in " : ""}flex ${isUser ? "justify-end" : "justify-start"}`} />',
    '<div className={cn("flex", extra)} />',
  ],
  invalid: [
    { code: '<svg className={`size-${size} animate-spin`} />', errors: [{ messageId: 'noDynamicClass' }] },
    { code: '<div className={`bg-${tone}-600`} />', errors: [{ messageId: 'noDynamicClass' }] },
    { code: '<div className={"text-" + color} />', errors: [{ messageId: 'noDynamicClass' }] },
  ],
})

ruleTester.run('require-focus-replacement', rule('require-focus-replacement'), {
  valid: [
    '<input className="focus-visible:outline-0 focus-visible:ring-2" />',
    '<input className="outline-0 focus-visible:outline-2" />',
    '<input className="outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]" />',
    '<input className="border" />',
  ],
  invalid: [
    ...['outline-0', 'focus-visible:outline-0', 'focus-visible:outline-none', 'outline-none focus-visible:outline-0', 'outline-none focus-visible:outline-none'].map((classes) => ({ code: `<input className="${classes}" />`, errors: [{ messageId: 'noBareOutlineNone' }] })),
    { code: '<input className="flex-1 bg-transparent outline-none" />', errors: [{ messageId: 'noBareOutlineNone' }] },
    { code: '<input className="outline-none focus:ring-2" />', errors: [{ messageId: 'noBareOutlineNone' }] },
  ],
})

ruleTester.run('no-placeholder-alt', rule('no-placeholder-alt'), {
  valid: ['<img alt="" />', '<img alt="Astra waving at a completed streak" />'],
  invalid: [
    { code: '<img alt="image" />', errors: [{ messageId: 'noPlaceholderAlt' }] },
    { code: '<img alt="Photo" />', errors: [{ messageId: 'noPlaceholderAlt' }] },
  ],
})

ruleTester.run('require-dialog-title', rule('require-dialog-title'), {
  valid: [
    '<DialogContent><DialogTitle>Delete habit</DialogTitle></DialogContent>',
    '<DialogContent><DialogHeader><DialogTitle className="sr-only">x</DialogTitle></DialogHeader></DialogContent>',
    '<div><p>not a dialog</p></div>',
  ],
  invalid: [
    { code: '<DialogContent><p>Are you sure?</p></DialogContent>', errors: [{ messageId: 'missingTitle' }] },
    { code: '<SheetContent><Body /></SheetContent>', errors: [{ messageId: 'missingTitle' }] },
  ],
})

ruleTester.run('no-dead-href', rule('no-dead-href'), {
  valid: ['<a href="/upgrade">Upgrade</a>', '<button onClick={fn}>Act</button>'],
  invalid: [{ code: '<a href="#" onClick={fn}>Act</a>', errors: [{ messageId: 'noDeadHref' }] }],
})

ruleTester.run('no-user-scalable-no', rule('no-user-scalable-no'), {
  valid: [
    'export const viewport = { themeColor: "#020618" }',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  ],
  invalid: [
    { code: 'export const viewport = { userScalable: false }', errors: [{ messageId: 'noZoomLock' }] },
    { code: 'export const viewport = { maximumScale: 1 }', errors: [{ messageId: 'noZoomLock' }] },
    {
      code: '<meta name="viewport" content="width=device-width, user-scalable=no" />',
      errors: [{ messageId: 'noZoomLock' }],
    },
  ],
})

ruleTester.run('animate-presence-exit', rule('animate-presence-exit'), {
  valid: [
    '<AnimatePresence><m.div exit={{ opacity: 0 }} /></AnimatePresence>',
    // The ancestor lives at the call site in another file - the sound composition.
    '<m.div exit={{ opacity: 0 }} />',
    // A non-motion child is composed elsewhere and cannot be judged here.
    '<AnimatePresence>{rows.map((r) => <NotificationRow key={r.id} />)}</AnimatePresence>',
  ],
  invalid: [
    {
      code: '<AnimatePresence>{show && <m.div initial={{ opacity: 0 }} />}</AnimatePresence>',
      errors: [{ messageId: 'presenceChildWithoutExit' }],
    },
  ],
})

ruleTester.run('animate-presence-stable-key', rule('animate-presence-stable-key'), {
  valid: [
    '<AnimatePresence>{rows.map((row) => <m.li key={row.id} exit={{}} />)}</AnimatePresence>',
    '<div>{rows.map((row, index) => <li key={index} />)}</div>',
  ],
  invalid: [
    {
      code: '<AnimatePresence>{rows.map((row, index) => <m.li key={index} exit={{}} />)}</AnimatePresence>',
      errors: [{ messageId: 'indexKey' }],
    },
  ],
})

ruleTester.run('no-jsx-logical-and', rule('no-jsx-logical-and'), {
  valid: [
    '<div>{isOpen && <Panel />}</div>',
    '<div>{count > 0 && <List />}</div>',
    '<div>{items.length > 0 ? <List /> : null}</div>',
    '<div>{!hidden && <Panel />}</div>',
  ],
  invalid: [
    { code: '<div>{items.length && <List />}</div>', errors: [{ messageId: 'noLogicalAnd' }] },
  ],
})

ruleTester.run('no-nested-component-definition', rule('no-nested-component-definition'), {
  valid: [
    'function Row() { return <li /> }\nfunction List() { return <ul><Row /></ul> }',
    'function List() { const renderRow = (r) => <li>{r}</li>; return <ul>{rows.map(renderRow)}</ul> }',
  ],
  invalid: [
    {
      code: 'function List() { function Row() { return <li /> } return <ul><Row /></ul> }',
      errors: [{ messageId: 'nestedComponent' }],
    },
  ],
})

ruleTester.run('will-change-discipline', rule('will-change-discipline'), {
  valid: [
    '<div className={isAnimating ? "will-change-transform" : ""} />',
    '<div className="transition-transform" />',
  ],
  invalid: [
    { code: '<div className="will-change-transform" />', errors: [{ messageId: 'noStaticWillChange' }] },
    { code: '<div className="will-change-[all]" />', errors: [{ messageId: 'noWillChangeAll' }] },
    { code: '<div style={{ willChange: "all" }} />', errors: [{ messageId: 'noWillChangeAll' }] },
  ],
})

ruleTester.run('no-raw-font-feature-tag', rule('no-raw-font-feature-tag'), {
  valid: [
    'const s = { fontVariantNumeric: "tabular-nums" }',
    'const s = { fontWeight: 600 }',
    'const s = { fontVariationSettings: \'"GRAD" 150\' }',
  ],
  invalid: [
    { code: 'const s = { fontVariationSettings: \'"wght" 600\' }', errors: [{ messageId: 'rawTag' }] },
    { code: 'const s = { fontFeatureSettings: \'"tnum" 1\' }', errors: [{ messageId: 'rawTag' }] },
  ],
})

ruleTester.run('no-calc-percentage-width', rule('no-calc-percentage-width'), {
  valid: [
    '<div style={{ width: "calc(100% - 32px)" }} />',
    '<div className="w-[calc(100%-var(--app-px)*2)]" />',
    '<div className="grid grid-cols-3 gap-4" />',
  ],
  invalid: [
    { code: '<div className="w-[calc(33%-1rem)]" />', errors: [{ messageId: 'noCalcWidth' }] },
    { code: '<div style={{ width: "calc(50% - 8px)" }} />', errors: [{ messageId: 'noCalcWidth' }] },
  ],
})

ruleTester.run('no-scroll-listener-motion', rule('no-scroll-listener-motion'), {
  valid: [
    'requestAnimationFrame(() => setIsVisible(true))',
    'observer.observe(node)',
    'window.addEventListener("resize", onResize)',
  ],
  invalid: [
    { code: 'window.addEventListener("scroll", onScroll)', errors: [{ messageId: 'noScrollListener' }] },
    {
      code: 'window.addEventListener("scroll", () => setOffset(window.scrollY))',
      errors: [{ messageId: 'noScrollIntoState' }],
    },
    {
      code: 'const loop = () => { setProgress(p); requestAnimationFrame(loop) }; requestAnimationFrame(() => { setProgress(1); requestAnimationFrame(loop) })',
      errors: [{ messageId: 'noRafState' }],
    },
  ],
})

ruleTester.run('no-draggable-onscroll', rule('no-draggable-onscroll'), {
  valid: [
    '<DraggableFlatList data={rows} onScrollOffsetChange={handleOffsetChange} />',
    '<FlatList data={rows} onScroll={handleScroll} scrollEventThrottle={16} />',
    '<DraggableFlatList data={rows} onScrollBeginDrag={handleScrollBeginDrag} />',
  ],
  invalid: [
    {
      code: '<DraggableFlatList data={rows} onScroll={handleScroll} />',
      errors: [{ messageId: 'noDiscardedScrollProp' }],
    },
    {
      code: '<DraggableFlatList data={rows} scrollEventThrottle={16} />',
      errors: [{ messageId: 'noDiscardedScrollProp' }],
    },
    {
      code: '<DraggableFlatList data={rows} onScroll={handleScroll} scrollEventThrottle={16} />',
      errors: [{ messageId: 'noDiscardedScrollProp' }, { messageId: 'noDiscardedScrollProp' }],
    },
  ],
})

ruleTester.run('react19-api', rule('react19-api'), {
  valid: [
    'const v = use(ThemeContext)',
    'function Row({ ref }) { return <li ref={ref} /> }',
    'const v = useContext(ThemeContext)',
    'const v = React.useContext(ThemeContext)',
  ],
  invalid: [
    { code: 'const C = forwardRef((props, ref) => <div ref={ref} />)', errors: [{ messageId: 'forwardRefRemoved' }] },
    { code: 'const C = React.forwardRef((props, ref) => <div ref={ref} />)', errors: [{ messageId: 'forwardRefRemoved' }] },
  ],
})

ruleTester.run('spacing-scale', rule('spacing-scale'), {
  valid: [
    '<div style={{ padding: "max(16px, env(safe-area-inset-left))", margin: "16px auto" }} />',
    '<div className="md:!p-4 px-[max(var(--orbit-space-16),env(safe-area-inset-left))] [padding:var(--orbit-space-24)]" />',
    'const row = { gap: 12 } as const; <div style={row} />',
    'const row = { gap: 12 } satisfies React.CSSProperties; <div style={row!} />',
    'const row = { gap: 12 }; <div style={(row as React.CSSProperties)} />',
    'const row = { gap: 14, ...runtimeStyle }; <div style={row} />',
    'const base = { gap: 14 }; <div style={{ ...base, gap: 12 }} />',
    'const base = { gap: 14 }; <div style={{ ...base, ...props.style }} />',
    'const base = { gap: 14 }; <View style={[{ ...base }, { gap: 12 }]} />',
    'const base = { gap: 12 }; <div style={{ gap: 14, ...base }} />',
    'const base = { gap: 12, ...runtimeStyle }; <div style={{ gap: 14, ...base }} />',
    'const base = { ...runtimeStyle, gap: spacing }; <div style={{ gap: 14, ...base }} />',
    'export const row = { gap: 14 }; <div style={row} />',
    'const base = { gap: 14 }; const row = { ...base, get gap() { return 12 } }; <div style={row} />',
    'const base = { gap: 14 }; const row = { ...base, gap: 12 }; <div style={row} />',
    'const base = { gap: 14 }; const escaped = { ...base }; consume(escaped); <div style={base} />',
    'const row = { gap: 14 }; row.gap = 12; <div style={row} />',
    'const row = { gap: 12 }; row.gap = 14; <div style={row} />',
    'const disabled = false; const row = disabled && { gap: 14 }; <div style={row} />',
    'const disabled = false; <div style={disabled && { gap: 14 }} />',
    'const { disabled } = { disabled: false }; <div style={disabled && { gap: 14 }} />',
    'const { disabled } = { disabled: false }; const row = disabled && { gap: 14 }; <div style={row} />',
    'const row = { gap: 14 }; delete row.gap; <div style={row} />',
    'const row = { gap: 14 }; Object.assign(row, { gap: 12 }); <div style={row} />',
    'const row = { gap: 14 }; consume(row); <div style={row} />',
    'const row = { gap: 14 }; ({ gap: row.gap } = source); <div style={row} />',
    'const row = { gap: 14 }; const alias = row; <div style={row} />',
    'const row = { gap: 14 }; returnStyle(row); <div style={row} />',
    'let row = { gap: 14 }; <div style={row} />',
    'const row = getStyle(); <div style={row} />',
    'const a = { ...b }; const b = { ...a }; <div style={a} />',
    '<div style={{ gap: 12, paddingInline: 16 }} />',
    '<div style={{ marginTop: 0, marginBottom: -8 }} />',
    '<div style={{ padding: "24px" }} />',
    '<div style={{ width: 34, height: 220, fontSize: 13 }} />',
    '<div style={{ gap: tokens.gap, padding: spacing.md }} />',
    '<div style={{ gap: 96, padding: 64 }} />',
    '<div className="flex gap-3 px-4 pb-12" />',
    '<div className="absolute inset-0 top-0 md:mt-6" />',
    '<div className="w-4 z-40 rounded-2xl grid-cols-2 space-y-2 translate-y-2 top-1/2" />',
    '<div className="gap-[16px] mt-[1.5rem]" />',
    '<div style={{ top: 1, right: -1 }} />',
    'const s = StyleSheet.create({ row: { gap: 8, paddingVertical: 24 } })',
    {
      code: 'const s = StyleSheet.create({ row: { gap: 9, paddingX: 26 } })',
      filename: 'packages/shared/src/theme/button.ts',
      options: [{ exemptFiles: ['packages/shared/src/theme/button.ts'] }],
    },
    { code: '<div style={{ gap: 10 }} />', options: [{ allow: [10] }] },
  ],
  invalid: [
    { code: 'const row = { padding: `20px` }', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const row = { padding: `20px ${safeInset}px` }', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ padding: "0.15em 0.4em" }} />', output: null, errors: [{ messageId: 'relativeSpacing' }, { messageId: 'relativeSpacing' }] },
    { code: '<div className="p-[0.15em]" />', output: null, errors: [{ messageId: 'relativeSpacing' }] },
    { code: '<div style={{ padding: "15px auto" }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const classes = `[margin:20px]`; <div className={classes} />', output: null, errors: [{ messageId: 'offScaleClass' }] },
    { code: 'export function styles() { return { marginVertical: 6 } }', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<ScrollView contentContainerStyle={{ padding: wide ? 20 : 16 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const sheet = { padding: "8px 20px 24px" }; consume(sheet)', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div className="p-px" />', output: null, errors: [{ messageId: 'offScaleClass' }] },
    { code: 'const cardClass = "p-5"; <div className={cardClass} />', output: null, errors: [{ messageId: 'offScaleClass' }] },
    { code: '<div style={{ padding: "20px var(--safe-bottom)" }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ margin: "20px auto" }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ padding: "calc(20px + env(safe-area-inset-bottom))" }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ padding: 20 as const }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div className="p-[20px]!" />', output: null, errors: [{ messageId: 'offScaleClass' }] },
    { code: '<div className="[padding:20px]" />', output: null, errors: [{ messageId: 'offScaleClass' }] },
    { code: '<div className="px-[max(20px,env(safe-area-inset-left))]" />', output: null, errors: [{ messageId: 'offScaleClass' }] },
    { code: 'const row = runtimeFlag && { gap: 14 }; <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={runtimeFlag && { gap: 14 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const { fallback } = { fallback: null }; <div style={fallback ?? { gap: 14 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const { fallback } = { fallback: null }; const row = fallback ?? { gap: 14 }; <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const { fallback = null } = { fallback: null }; <div style={fallback ?? { gap: 14 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const { fallback } = { ...defaults, fallback: null }; <div style={fallback ?? { gap: 14 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const [fallback] = [null]; <div style={fallback ?? { gap: 14 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const row = ({ gap: 14 } || { gap: 12 }); <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 14 } || { gap: 12 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const row = ({ gap: 14 } ?? { gap: 12 }); <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 14 } ?? { gap: 12 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; const row = base || { gap: 12 }; <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <div style={base ?? { gap: 12 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const SETTINGS_ROW_STYLE: React.CSSProperties = { padding: "20px", gap: 14 }; <div style={SETTINGS_ROW_STYLE} />', output: null, errors: [{ messageId: 'offScaleStyle' }, { messageId: 'offScaleStyle' }] },
    { code: 'const PRO_BADGE_STYLE = { padding: "2px 6px" }; <span style={PRO_BADGE_STYLE} />', output: null, errors: [{ messageId: 'offScaleStyle' }, { messageId: 'offScaleStyle' }] },
    { code: 'function Row() { const style = { gap: 14 } as const; return <div style={style} /> }', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const style = { gap: 14 } satisfies React.CSSProperties; <div style={style!} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; const row = { ...base }; <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const CONTROL_STYLE = { padding: "15px 16px" } as const; <input style={{ ...CONTROL_STYLE, minHeight: 54 }} />; <textarea style={{ ...CONTROL_STYLE, minHeight: 54 }} />', output: 'const CONTROL_STYLE = { padding: "16px 16px" } as const; <input style={{ ...CONTROL_STYLE, minHeight: 54 }} />; <textarea style={{ ...CONTROL_STYLE, minHeight: 54 }} />', errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const SETTINGS_ROW_STYLE: React.CSSProperties = { padding: "20px", gap: 14 }; <button style={{ ...SETTINGS_ROW_STYLE, border: 0 }} />; <div style={SETTINGS_ROW_STYLE} />', output: null, errors: [{ messageId: 'offScaleStyle' }, { messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <div style={{ ...base, padding: 15 }} />', output: 'const base = { gap: 14 }; <div style={{ ...base, padding: 16 }} />', errors: [{ messageId: 'offScaleStyle' }, { messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <div style={active ? { ...base } : undefined} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <div style={{ ...base } as React.CSSProperties} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <div style={{ ...base } satisfies React.CSSProperties} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <div style={active ? ({ ...base } as React.CSSProperties) : undefined} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 14 } as React.CSSProperties} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { gap: 14 }; <View style={[{ ...base }, { gap: 12 }]} />; <View style={base} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const base = { padding: 12 }; <div style={{ gap: 14, ...base }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 14, ...props.style }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const row = { ...runtimeStyle, gap: 14 }; <div style={row} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: 'const row = { gap: 14 }; <><div style={row} /><span style={row} /></>', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    // DESIGN.md drops 20, 28, 40 and 56. Each is EXACTLY midway between two surviving
    // steps, so isUnambiguous() refuses to autofix and a human picks the direction.
    { code: '<div style={{ gap: 20 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 28 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 40 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    { code: '<div style={{ gap: 56 }} />', output: null, errors: [{ messageId: 'offScaleStyle' }] },
    {
      code: '<div style={{ gap: 13 }} />',
      output: '<div style={{ gap: 12 }} />',
      errors: [{ messageId: 'offScaleStyle' }],
    },
    {
      code: '<div style={{ paddingVertical: 9, gap: 7 }} />',
      output: '<div style={{ paddingVertical: 8, gap: 8 }} />',
      errors: [{ messageId: 'offScaleStyle' }, { messageId: 'offScaleStyle' }],
    },
    {
      code: '<div style={{ marginTop: -3 }} />',
      output: '<div style={{ marginTop: -4 }} />',
      errors: [{ messageId: 'offScaleStyle' }],
    },
    {
      code: '<div style={{ padding: "15px" }} />',
      output: '<div style={{ padding: "16px" }} />',
      errors: [{ messageId: 'offScaleStyle' }],
    },
    {
      code: '<div style={{ gap: 10 }} />',
      output: null,
      errors: [{ messageId: 'offScaleStyle' }],
    },
    {
      code: '<div style={{ paddingInline: 18, rowGap: 14, marginBlock: 22 }} />',
      output: null,
      errors: [
        { messageId: 'offScaleStyle' },
        { messageId: 'offScaleStyle' },
        { messageId: 'offScaleStyle' },
      ],
    },
    {
      code: '<div style={{ padding: 1 }} />',
      output: null,
      errors: [{ messageId: 'offScaleStyle' }],
    },
    {
      code: 'const s = StyleSheet.create({ row: { gap: 7 }, cell: { paddingHorizontal: 9 } })',
      output: 'const s = StyleSheet.create({ row: { gap: 8 }, cell: { paddingHorizontal: 8 } })',
      errors: [{ messageId: 'offScaleStyle' }, { messageId: 'offScaleStyle' }],
    },
    {
      code: '<div className="gap-[13px]" />',
      output: '<div className="gap-3" />',
      errors: [{ messageId: 'offScaleClass' }],
    },
    {
      code: '<div className="md:mt-[15px]" />',
      output: '<div className="md:mt-4" />',
      errors: [{ messageId: 'offScaleClass' }],
    },
    {
      code: '<div className="p-1.5 px-2.5 mt-0.5" />',
      output: null,
      errors: [
        { messageId: 'offScaleClass' },
        { messageId: 'offScaleClass' },
        { messageId: 'offScaleClass' },
      ],
    },
    {
      code: '<div className={cn("flex", "gap-[18px]")} />',
      output: null,
      errors: [{ messageId: 'offScaleClass' }],
    },
    {
      code: '<div className={`flex ${x} pt-[9px]`} />',
      output: null,
      errors: [{ messageId: 'offScaleClass' }],
    },
    {
      code: '<div style={{ top: 3 }} />',
      output: '<div style={{ top: 4 }} />',
      errors: [{ messageId: 'offScaleStyle' }],
    },
  ],
})

ruleTester.run('no-oklch-outside-web-tokens', rule('no-oklch-outside-web-tokens'), {
  valid: [
    'const c = "#C4530F"',
    'const c = "rgb(196 83 15)"',
    'const label = "oklchophobia"',
  ],
  invalid: [
    { code: 'const c = "oklch(0.6 0.15 45)"', errors: [{ messageId: 'noOklch' }] },
    { code: 'const c = `oklch(${l} 0.15 45)`', errors: [{ messageId: 'noOklch' }] },
  ],
})

ruleTester.run('no-sparkle-ai-marker', rule('no-sparkle-ai-marker'), {
  valid: [
    "import { OrbitMascot } from '@/components/ui/orbit-mascot'",
    '<OrbitMascot size={16} />',
    '<span>Talk to Orbit</span>',
  ],
  invalid: [
    { code: "import { Sparkles } from '@/components/ui/icons'", errors: [{ messageId: 'noSparkle' }] },
    { code: "export { IconSparkles as Sparkles } from '@tabler/icons-react'", errors: [{ messageId: 'noSparkle' }] },
    { code: "export { IconSparkles as Highlight } from '@tabler/icons-react'", errors: [{ messageId: 'noSparkle' }] },
    { code: '<Sparkles size={16} />', errors: [{ messageId: 'noSparkle' }] },
    { code: '<span>✨ Orbit</span>', errors: [{ messageId: 'noSparkle' }] },
  ],
})

ruleTester.run('no-spinner', rule('no-spinner'), {
  valid: [
    "import { Skeleton, SkeletonFace } from '@/components/ui/skeleton'",
    '<Skeleton variant="fill" grouped />',
    '<span className="skeleton-pulse rounded-full" />',
    "document.querySelector('.animate-spin')",
    '<div className="animate-spinner-free" />',
    "const status = 'spinning'",
    "import { RefreshControl } from 'react-native'",
    `<RefreshControl refreshing={false} onRefresh={refresh} colors={['transparent']} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} />`,
    '<View accessibilityRole="progressbar" accessibilityState={{ busy: true }}><Skeleton variant="fill" grouped /></View>',
    '<div role="progressbar" aria-valuenow={40}><svg><circle r={8} /></svg></div>',
    '<View accessibilityRole="progressbar" accessibilityValue={{ now: 40 }}><Svg><Circle r={8} /></Svg></View>',
    "const pulse = Animated.loop(Animated.timing(opacity, { toValue: 0.55, useNativeDriver: true }))",
    "const chevron = { transform: [{ rotate: open ? '180deg' : '0deg' }] }",
    "const pending = withRepeat(withTiming(0.35), 3, true)",
    "<div style={{ animation: 'skeleton-pulse 1.1s ease-in-out 3' }} />",
    `<FlatList data={rows} renderItem={renderRow} refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} colors={['transparent']} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} />} />`,
    '<FlatList data={rows} renderItem={renderRow} onEndReached={loadMore} />',
    "rotation.value = withTiming(open ? 180 : 0)",
    "<motion.span animate={{ rotate: 360 }} transition={{ duration: 0.3 }} />",
    "<motion.span animate={{ opacity: [1, 0.55, 1] }} transition={{ repeat: Infinity }} />",
    "<motion.span animate={{ rotate: [0, 360, 0] }} transition={{ duration: 0.3 }} />",
    "export { IconRefresh as RefreshCw } from '@tabler/icons-react'",
    'const habitId = 10n',
    'const turns = 360n',
    'const wheel = withRepeat(withTiming(1), -1); const half = interpolate(progress.value, [0, 1], [0, 180])',
    'const wheel = withRepeat(withTiming(1), -1); const share = interpolate(angle.value, [0, 360], [0, 1])',
    'const listProps = { data: rows, renderItem: renderRow }; const list = <FlatList {...listProps} />',
    'const style = { transform: [{ rotate: `${progress.value * 360}deg` }] }',
    'const wheel = withRepeat(withTiming(1), -1); const share = angle.value / 360',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const tilt = { transform: [{ rotate: `${progress.value * 180}deg` }] }',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const circumference = 2 * Math.PI * radius; const ring = <Circle strokeDasharray={`${circumference} ${circumference}`} />',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const dash = { strokeDasharray: `${2 * Math.PI * radius}px` }',
    'const pulse = Animated.loop(Animated.timing(opacity, { toValue: 0.55, useNativeDriver: true })); Animated.timing(offset, { toValue: 2 * Math.PI * radius, useNativeDriver: false })',
    'phase.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${0.2 * Math.sin(phase.value * 2 * Math.PI)}rad` }] }',
    'phase.value = withRepeat(withTiming(2 * Math.PI, { duration: 3000 }), -1); const style = { transform: [{ rotate: `${0.2 * Math.sin(phase.value)}rad` }] }',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const style = { transform: [{ rotate: `${(degrees / 180) * Math.PI}rad` }] }',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const style = { transform: [{ rotate: `${rotation.value}rad` }] }',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const half = { transform: [{ rotate: `${progress.value * Math.PI}rad` }] }',
    "<Animated.View style={{ animationName: { from: { opacity: 1 }, to: { opacity: 0.4 } }, animationDuration: '1s', animationIterationCount: 'infinite' }} />",
    "<Animated.View style={{ animationName: { to: { transform: [{ rotate: '360deg' }] } }, animationDuration: '1s', animationIterationCount: 1 }} />",
    'const pulse = withRepeat(withTiming(0.35), -1, true); const angle = event.rotation; const style = { transform: [{ rotate: `${angle}rad` }] }',
    'const pulse = withRepeat(withTiming(0.35), -1, true); const half = useDerivedValue(() => progress.value * Math.PI); const style = { transform: [{ rotate: `${half.value}rad` }] }',
    "<Animated.View style={{ animationName: { from: { opacity: 1 }, to: { opacity: 0.4 } }, animationDuration: '1s', animationIterationCount: ['infinite'] }} />",
    "<Animated.View style={{ animationName: { to: { transform: [{ rotate: '360deg' }] } }, animationDuration: '1s', animationIterationCount: [1, 2] }} />",
    "const pulse = withRepeat(withTiming(0.35), -1, true); const chevron = { transform: open ? 'rotate(0deg)' : 'rotate(-90deg)' }",
    "const pulse = withRepeat(withTiming(0.35), -1, true); const tint = { filter: 'hue-rotate(360deg)' }",
    'const HALF_TURN = 180; turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${turn.value * HALF_TURN}deg` }] }',
    'const FULL_TURN = 360; const wheel = withRepeat(withTiming(1), -1); const share = angle.value / FULL_TURN',
    'turn.value = withRepeat(withTiming(1), -1); const angle = angle * 2; const style = { transform: [{ rotate: `${angle}rad` }] }',
    'const settle = withSpring()',
    'offset.value = withRepeat(withTiming(2 * Math.PI * radius), -1); const style = { transform: [{ rotate: `${rotation.value}rad` }] }',
  ],
  invalid: [
    { code: "import { ActivityIndicator, View } from 'react-native'", errors: [{ messageId: 'noSpinner' }] },
    { code: '<ActivityIndicator size="small" />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<RN.ActivityIndicator />', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const Indicator = ReactNative.ActivityIndicator', errors: [{ messageId: 'noSpinner' }] },
    { code: "import { Loader2 } from '@/components/ui/icons'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { IconLoader2 as Loader2 } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { LoaderCircle } from 'lucide-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: '<Loader2 className="size-4" />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<svg className="size-6 animate-spin text-[var(--fg-3)]" />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<svg className={`motion-safe:animate-spin ${tone}`} />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<span className="animate-[spin_1s_linear_infinite]" />', errors: [{ messageId: 'noSpinner' }] },
    { code: "import { Spinner } from '@/components/ui/spinner'", errors: [{ messageId: 'noSpinner' }] },
    { code: '<Spinner size="small" />', errors: [{ messageId: 'noSpinner' }] },
    { code: "import { CircularProgress } from '@mui/material'", errors: [{ messageId: 'noSpinner' }] },
    { code: '<CircularProgress />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<RefreshControl refreshing={isFetching} onRefresh={refetch} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<FlatList data={rows} renderItem={renderRow} refreshing={busy} onRefresh={refetch} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<Animated.FlatList data={rows} renderItem={renderRow} refreshing={false} onRefresh={refetch} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<SectionList sections={sections} onRefresh={refetch} refreshing={busy} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<ScrollView onRefresh={refetch} refreshing={busy} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<FlashList data={rows} renderItem={renderRow} onRefresh={refetch} refreshing={busy} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<VirtualizedList data={rows} onRefresh={refetch} refreshing={busy} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: 'rotation.value = withRepeat(withTiming(360, { duration: 1000 }), -1)', errors: [{ messageId: 'noSpinner' }] },
    { code: 'rotation.value = withRepeat(withTiming(-360), -1); const style = { transform: [{ rotate: `${rotation.value}deg` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'Animated.loop(Animated.timing(spin, { toValue: 360, useNativeDriver: true }))', errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, ease: "linear" }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.span animate={{ rotate: [0, 360] }} transition={{ repeat: Infinity, ease: "linear" }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.span animate={{ rotate: [0, -360] }} transition={{ repeat: Infinity }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.div animate={{ rotateZ: -360 }} transition={{ repeat: Number.POSITIVE_INFINITY }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: "export { IconLoader2 as Loader2 } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "export { IconLoader2 as Busy } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "export { Spinner } from './spinner'", errors: [{ messageId: 'noSpinner' }] },
    { code: `<RefreshControl refreshing={false} onRefresh={refetch} colors={['transparent']} progressBackgroundColor="transparent" tintColor={tokens.primary} progressViewOffset={-192} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: `<RN.RefreshControl refreshing={false} colors={['transparent']} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={20} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: `<RefreshControl refreshing={false} colors={[tokens.primary]} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<RefreshControl {...refreshProps} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<View accessibilityRole="progressbar"><Svg><Circle r={8} /></Svg></View>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<div role="progressbar" aria-label="Loading">{busy ? <svg className="ring" /> : null}</div>', errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = Animated.loop(Animated.timing(turn, { toValue: 1, useNativeDriver: true })); const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })", errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = withRepeat(withTiming(1, { duration: 900 }), -1); const turn = '1turn'", errors: [{ messageId: 'noSpinner' }] },
    { code: "<div style={{ animation: 'spin 1s linear infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1, { duration: 900 }), -1); const style = { transform: [{ rotate: `${interpolate(turn.value, [0, 1], [0, 360])}deg` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const angle = Reanimated.interpolate(turn.value, [0, 1], [0, -360])', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1, { duration: 900 }), -1); const style = { transform: [{ rotate: `${turn.value * 360}deg` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const wheel = withRepeat(withTiming(1), -1); const angle = 360 * turn.value', errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.span animate={{ rotate: progress * -360 }} transition={{ repeat: Infinity }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1, { duration: 900 }), -1); const style = { transform: [{ rotate: `${turn.value * 2 * Math.PI}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotateZ: `${Math.PI * -2 * turn.value + offset}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: "turn.value = withRepeat(withTiming(1), -1); const angle = turn.value * 2 * Math.PI + 'rad'", errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${interpolate(turn.value, [0, 1], [0, 2 * Math.PI])}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.div style={{ transform: `rotate(${turn * 2 * Math.PI}rad)` }} transition={{ repeat: Infinity }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: 'rotation.value = withRepeat(withTiming(2 * Math.PI, { duration: 900 }), -1); const style = { transform: [{ rotate: `${rotation.value}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = withRepeat(withTiming(1, { duration: 900 }), -1); const turn = '400grad'", errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = withRepeat(withTiming(1, { duration: 900 }), -1); const turn = '6.2832rad'", errors: [{ messageId: 'noSpinner' }] },
    { code: "<Animated.View style={{ animationName: { to: { transform: [{ rotate: '360deg' }] } }, animationDuration: '1s', animationIterationCount: 'infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = { animationName: { from: { transform: [{ rotate: '0deg' }] }, to: { transform: [{ rotate: '1turn' }] } }, animationIterationCount: Infinity }", errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = { animationName: { to: { transform: [{ rotate: '-360deg' }] } }, animationDuration: '900ms', animationIterationCount: 'infinite' as const }", errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = useAnimatedStyle(() => { const angle = turn.value * 2 * Math.PI; return { transform: [{ rotate: `${angle}rad` }] } })', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = useAnimatedStyle(() => { const angle = interpolate(turn.value, [0, 1], [0, 2 * Math.PI]); return { transform: [{ rotate: `${angle}rad` }] } })', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = useAnimatedStyle(() => { const angle = turn.value * 2 * Math.PI; return { transform: [{ rotate: `${angle + offset}rad` }] } })', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const angle = useDerivedValue(() => turn.value * 2 * Math.PI); const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}rad` }] }))', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const angle = useDerivedValue(() => { return turn.value * 2 * Math.PI }); const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}rad` }] }))', errors: [{ messageId: 'noSpinner' }] },
    { code: "<Animated.View style={{ animationName: { to: { transform: [{ rotate: '360deg' }] } }, animationDuration: '1s', animationIterationCount: ['infinite'] }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<Animated.View style={{ animationName: { to: { transform: 'rotate(360deg)' } }, animationDuration: '1s', animationIterationCount: 'infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = { animationName: { to: { transform: 'rotate(6.2832rad)' } }, animationDuration: '900ms', animationIterationCount: 'infinite' }", errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.div animate={{ transform: 'rotate(360deg)' }} transition={{ repeat: Infinity, ease: 'linear' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${-(turn.value * 2 * Math.PI)}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${turn.value * 2 * Math.PI - offset}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${(turn.value * 2 * Math.PI) % full}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = useAnimatedStyle(() => { const base = turn.value * 2 * Math.PI; const angle = base; return { transform: [{ rotate: `${angle}rad` }] } })', errors: [{ messageId: 'noSpinner' }] },
    { code: "<Animated.View style={{ animationName: { to: { transform: [{ rotate: '360deg' }] } }, animationDuration: '1s', animationIterationCount: ['infinite'] as const }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.div animate={{ transform: 'rotateZ(1turn)' }} transition={{ repeat: Infinity }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.div animate={{ transform: 'rotateX(400grad)' }} transition={{ repeat: Infinity }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { Loader } from 'lucide-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { Loader2Icon } from 'lucide-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { LoaderCircleIcon } from 'lucide-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { IconLoader } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { IconLoader3 } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { IconLoaderQuarter } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import { IconLoader2 as Busy } from '@tabler/icons-react'", errors: [{ messageId: 'noSpinner' }] },
    { code: "import Spinner from '@/components/ui/spinner'", errors: [{ messageId: 'noSpinner' }] },
    { code: "export { Busy as Spinner } from './busy'", errors: [{ messageId: 'noSpinner' }] },
    { code: "export { Busy as 'Spinner' } from './busy'", errors: [{ messageId: 'noSpinner' }] },
    { code: "<div style={{ animation: 'fade 1s, spin 1s linear infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<div style={{ animation: 'fade 1s,spin 1s linear infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<div style={{ animation: 'spin 900ms linear infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<div style={{ animation: 'spin 0.8s linear infinite' }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = withRepeat(withTiming(1, { duration: 900 }), -1); const turn = ' 360deg '", errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.div animate={{ transform: 'rotateY( -360deg )' }} transition={{ repeat: Infinity }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: '<motion.div animate={{ rotation: 360 }} transition={{ repeat: Infinity }} />', errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.span animate={{ 'rotate': 360 }} transition={{ repeat: Infinity }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.span animate={{ 'rotate': [0, 360] }} transition={{ repeat: Infinity }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: "<motion.span animate={{ rotate: 360 }} transition={{ 'repeat': Infinity }} />", errors: [{ messageId: 'noSpinner' }] },
    { code: 'rotation.value = withRepeat(withSpring(360), -1)', errors: [{ messageId: 'noSpinner' }] },
    { code: "const wheel = { animationName: { to: { transform: [{ rotate: '360deg' }] } }, animationIterationCount: ['infinite'] satisfies string[] }", errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${offset + turn.value * 2 * Math.PI}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${(turn.value * 2 * Math.PI) as number}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const first = turn.value * 2 * Math.PI; const second = first; const third = second; const angle = third; const style = { transform: [{ rotate: `${angle}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'turn.value = withRepeat(withTiming(1), -1); const angle = useDerivedValue(function () { return turn.value * 2 * Math.PI }); const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}rad` }] }))', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const wheel = withRepeat(withTiming(2 * Math.PI), -1); function Wheel({ rotation }) { return { transform: [{ rotate: `${rotation}rad` }] } }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'rotation.value = withRepeat(withTiming(-(2 * Math.PI), { duration: 900 }), -1); const style = { transform: [{ rotate: `${rotation.value}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: '<View accessibilityRole="progressbar"><Svg /></View>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<g role="progressbar"><circle r={8} /></g>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<G accessibilityRole="progressbar"><Circle r={8} /></G>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<div role="progressbar"><span className="ring"><svg /></span></div>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<div role="progressbar"><><svg /></></div>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<div role="progressbar">{done ? null : <svg />}</div>', errors: [{ messageId: 'noSpinner' }] },
    { code: '<div role="progressbar">{busy && <svg />}</div>', errors: [{ messageId: 'noSpinner' }] },
    { code: "<div role={'progressbar' as const}><svg /></div>", errors: [{ messageId: 'noSpinner' }] },
    { code: "<div role={'progressbar' satisfies string}><svg /></div>", errors: [{ messageId: 'noSpinner' }] },
    { code: `<RefreshControl refreshing={true} colors={['transparent']} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: `<RefreshControl refreshing={false} colors={['transparent']} progressBackgroundColor={tokens.surface} tintColor="transparent" progressViewOffset={-192} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: `<RefreshControl refreshing={false} colors={['black']} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: `<RefreshControl refreshing={false} colors={[]} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: `<RefreshControl refreshing={false} colors={['transparent']} progressBackgroundColor="transparent" tintColor="transparent" progressViewOffset={-192} {...refreshProps} />`, errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: "<ScrollView {...{ 'onRefresh': refetch }} />", errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: 'const listProps = { data: rows, onRefresh: refetch, refreshing: busy }; const list = <FlatList {...listProps} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: 'function Rows({ onRefresh }) { const base = { onRefresh }; const listProps = { ...base, data: rows }; return <Animated.FlatList {...listProps} /> }', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: '<ScrollView {...{ onRefresh: refetch, refreshing: busy }} />', errors: [{ messageId: 'visibleRefreshIndicator' }] },
    { code: 'const FULL_TURN = 360; turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${turn.value * FULL_TURN}deg` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const REVERSE_TURN = -360; turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${turn.value * REVERSE_TURN}deg` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const first = 360; const second = first; const third = second; const fourth = third; rotation.value = withRepeat(withTiming(fourth), -1)', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const TAU = 2 * Math.PI; rotation.value = withRepeat(withTiming(TAU), -1); const style = { transform: [{ rotate: `${rotation.value}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
    { code: 'const TAU = 2 * Math.PI; turn.value = withRepeat(withTiming(1), -1); const style = { transform: [{ rotate: `${turn.value * TAU}rad` }] }', errors: [{ messageId: 'noSpinner' }] },
  ],
})

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'type-fixtures')
const SUBJECT = join(FIXTURES, 'subject.tsx')

process.env.CI = 'true'

const typedTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
      project: './tsconfig.json',
      tsconfigRootDir: FIXTURES,
      disallowAutomaticSingleRunInference: true,
    },
  },
})

const inSubject = (cases) =>
  cases.map((entry) => (typeof entry === 'string' ? { code: entry, filename: SUBJECT } : { ...entry, filename: SUBJECT }))

typedTester.run('icon-size-grid', rule('icon-size-grid'), {
  valid: inSubject([
    ...[16, 20, 24].flatMap((size) => [
      `import { Check } from './icons'; export const a = <Check className="size-[${size}px]" />`,
      `import { Check } from './icons'; export const a = <Check className="w-[${size}px] h-[${size}px]" />`,
    ]),
    'import { Check } from \'./icons\'; export const a = <Check className="size-6 min-w-[22px] max-h-[22px]" />',
    'import { Check } from \'./icons\'; export const a = <Check className="size-[1.5rem] size-[var(--icon-size)]" />',
    'import { Check } from \'./icons\'; declare const classes: string; export const a = <Check className={classes} />',
    'import { Check } from \'./icons\'; export const a = <Check className="[&_path]:w-[22px]" />',
    '<div className="size-[22px] w-[18px] h-[18px]" />',
    'declare const Card: (props: { className?: string }) => unknown; export const a = <Card className="size-[22px]" />',
    ...['OrbitMascot'].map((name) =>
      `declare const ${name}: (props: { className?: string }) => unknown; export const a = <${name} className="size-[96px] w-[48px] h-[48px]" />`,
    ),
    "import { Check } from './icons'; export const a = <Check size={16} />",
    "import { Check } from './icons'; export const a = <Check size={20} />",
    "import { Check } from './icons'; export const a = <Check size={24} />",
    // Tabler accepts a string size, and an on-grid one is still on the grid
    "import { Check } from './icons'; export const a = <Check size=\"16\" />",
    "import { Check } from './icons'; export const a = <Check size={\"24\"} />",
    // a unit or a percentage is not a value this rule can place on the grid
    "import { Check } from './icons'; export const a = <Check size=\"1.5rem\" />",
    "import { Check } from './icons'; export const a = <Check size=\"100%\" />",
    // a runtime value is not a literal, and a rule cannot read one
    "import { Check } from './icons'; declare const iconSize: number; export const a = <Check size={iconSize} />",
    // the marks answer to neither the type scale nor the icon grid, and they are excluded
    // because their props are declared locally, not because they were named in a list
    "import { OrbitMascot } from './icons'; export const a = <OrbitMascot size={96} />",
    // a local component that merely has a size prop is not an icon
    'declare const Card: (props: { size?: number }) => unknown; export const a = <Card size={13} />',
    // no import at all, so the checker has no icon to attribute it to
    'declare const Check: (props: { size?: number }) => unknown; export const a = <Check size={13} />',
  ]),
  invalid: inSubject([
    // Each regression also renders a control that must stay silent. One diagnostic proves
    // that conditions on the icon are checked without treating another node as the icon.
    ...[
      ['sm:size-[22px]', 'sm:size-[24px]'],
      ['hover:w-[22px]', 'hover:w-[16px]'],
      ['focus:h-[22px]', 'focus:h-[20px]'],
      ['dark:size-[22px]', '[&_path]:w-[22px]'],
      ['size-[22px]!', 'before:size-[22px]'],
      ['group-hover:size-[22px]', 'after:h-[22px]'],
      ['md:dark:hover:size-[22px]!', 'sm:before:w-[22px]!'],
      ['peer-focus:w-[22px]', 'hover:[&_path]:w-[22px]!'],
      ['data-[state=open]:h-[22px]', '[&:hover_path]:h-[22px]'],
      ['supports-[display:grid]:size-[22px]', '*:w-[22px]'],
      ['min-[500px]:size-[22px]', '**:h-[22px]'],
      ['[@media(min-width:500px)]:size-[22px]', 'first-letter:w-[22px]'],
      ['has-[:focus]:size-[22px]', 'first-line:h-[22px]'],
      ['group-[:nth-of-type(3)_&]:w-[22px]', 'marker:w-[22px]'],
      ['@sm/card:h-[22px]', 'selection:h-[22px]'],
      ['not-hover:w-[22px]', 'file:w-[22px]'],
      ['aria-checked:h-[22px]!', 'placeholder:h-[22px]'],
      ['motion-safe:size-[22px]', 'backdrop:w-[22px]'],
      ['sm:w-[22px]!', 'details-content:h-[22px]'],
      ['focus:h-[22px]!', 'sm:w-[16px]! hover:h-[20px]! dark:size-[24px]!'],
    ].map(([offGrid, control]) => ({
      code: `import { Check } from './icons'; export const a = <><Check className="${offGrid}" /><Check className="${control}" /></>`,
      errors: [{ messageId: 'offGridIconSize', data: { size: '22' }, line: 1, column: 60 }],
    })),
    ...[
      'className="size-[22px]"',
      'className="w-[22px] h-[22px]"',
      'className="h-[22px] shrink-0 w-[22px]"',
      'className={"size-[22px]"}',
      'className={`size-[22px]`}',
      'className={`size-[22px] ${tone}`}',
      'className={active ? "size-[22px]" : "size-[24px]"}',
      'className={["w-[22px]", "h-[22px]", tone].filter(Boolean).join(" ")}',
      'className="w-[22px] h-[24px]"',
      'className="w-[24px] h-[22px]"',
      'size={24} className="size-[22px]"',
    ].map((attributes) => ({
      code: `import { Check } from './icons'; declare const tone: string; declare const active: boolean; export const a = <Check ${attributes} />`,
      errors: [{
        messageId: 'offGridIconSize',
        data: { size: '22' },
        line: 1,
        column: "import { Check } from './icons'; declare const tone: string; declare const active: boolean; export const a = <Check ".length + attributes.indexOf('className') + 1,
      }],
    })),
    {
      code: 'import { Check } from \'./icons\'; export const a = <Check className="size-[22.5px]" />',
      errors: [{ messageId: 'offGridIconSize', data: { size: '22.5' } }],
    },
    {
      code: 'import { Check } from \'./icons\'; export const a = <Check className="w-[18px] h-[22px]" />',
      errors: [{ messageId: 'offGridIconSize', data: { size: '18' } }, { messageId: 'offGridIconSize', data: { size: '22' } }],
    },
    {
      code: 'import { Check } from \'./icons\'; const Icon = Check; export const a = <Icon className="size-[22px]" />',
      errors: [{ messageId: 'offGridIconSize' }],
    },
    {
      code: 'import { Check, Trash2 } from \'./icons\'; declare const key: "a" | "b"; const icons = { a: Check, b: Trash2 } as const; const Icon = icons[key]; export const a = <Icon className="w-[22px] h-[22px]" />',
      errors: [{ messageId: 'offGridIconSize' }],
    },
    {
      code: 'import { Check } from \'./icons\'; const cards = [{ icon: Check }]; export const a = cards.map((card) => <card.icon className="size-[22px]" />)',
      errors: [{ messageId: 'offGridIconSize' }],
    },
    {
      code: "import { Check } from './icons'; export const a = <Check size={22} />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    {
      code: "import { Trash2, Receipt } from './icons'; export const a = <><Trash2 size={12} /><Receipt size={28} /></>",
      errors: [{ messageId: 'offGridIconSize' }, { messageId: 'offGridIconSize' }],
    },
    // `size="22"` reaches the SVG as width and height 22 and renders exactly as softly
    {
      code: "import { Check } from './icons'; export const a = <Check size=\"22\" />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    {
      code: "import { Check } from './icons'; export const a = <Check size={\"18\"} />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    // round 2: the barrel alias
    {
      code: "import { Check } from './icons'; const Icon = Check; export const a = <Icon size={22} />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    // round 5: a lookup map indexed at render time
    {
      code: "import { Check, Trash2 } from './icons'; declare const key: 'a' | 'b'; const map = { a: Check, b: Trash2 }; const Icon = map[key]; export const el = <Icon size={18} />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    // round 8: `as const` wraps the initializer in a TSAsExpression
    {
      code: "import { Check } from './icons'; declare const k: 'a'; const M = { a: Check } as const; const Icon = M[k]; export const el = <Icon size={22} />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    // round 9: a descriptor array carrying the icon under a key
    {
      code: "import { Check } from './icons'; const CARDS = [{ key: 'a', icon: Check }]; const Icon = CARDS[0].icon; export const el = <Icon size={18} />",
      errors: [{ messageId: 'offGridIconSize' }],
    },
    // round 10: the root identifier is the callback parameter, not the array. This is the hop
    // that stopped the AST revision converging, and it needs no rule of its own here.
    {
      code: "import { Check } from './icons'; const CARDS = [{ key: 'a', icon: Check }]; export const el = CARDS.map((card) => { const Row = card.icon; return <Row key={card.key} size={28} /> })",
      errors: [{ messageId: 'offGridIconSize' }],
    },
  ]),
})

ruleTester.run('no-pill-radius-on-static', rule('no-pill-radius-on-static'), {
  valid: [
    '<PillButton className="rounded-full" />',
    '<button className="rounded-full" />',
    '<div className="rounded-full" onClick={go} />',
    '<Avatar className="rounded-full" />',
    '<ProgressRing className="rounded-full" />',
    '<div className="rounded-2xl" />',
    '<Pressable style={{ borderRadius: 999 }} />',
    '<div className="rounded-full bg-surface" />',
    '<div className="animate-pulse rounded-full">{label}</div>',
    '<div style={{ borderRadius: 999, height: 7 }} />',
    // an avatar sized from one variable is a circle at every value of that variable
    "const a = <div className={['rounded-full', c].filter(Boolean).join(' ')} style={{ width: size, height: size }}>{initials}</div>",
    "const s = StyleSheet.create({ chip: { borderRadius: radius.full } }); const a = <Pressable style={s.chip}><Text>Go</Text></Pressable>",
    // a resolved style whose radius is not a pill
    "const s = StyleSheet.create({ card: { borderRadius: radius.md } }); const a = <View style={s.card}><Text>Card</Text></View>",
    // a resolved circle: equal absolute width and height
    "const s = StyleSheet.create({ avatar: { borderRadius: radius.full, width: 40, height: 40 } }); const a = <View style={s.avatar}><Text>TL</Text></View>",
    // an activation handler proves the control even on a plain View
    "const s = StyleSheet.create({ chip: { borderRadius: radius.full } }); const a = <View style={s.chip} onTouchEnd={go}><Text>Go</Text></View>",
    // a style built by a call is not a literal this rule can read, and it says so rather than guessing
    "const a = <View style={toneStyles(tone).container}><Text>Pro</Text></View>",
    // An icon-valued child is a round wrapper, not a chip. Counting every expression container as
    // text reported these, which is the false positive the text discriminator exists to prevent.
    '<div className="rounded-full bg-surface">{icon}</div>',
    '<div className="rounded-full bg-surface">{ready && <Icon />}</div>',
    "const a = <View style={{ borderRadius: 999 }}>{icon}</View>",
    // a still-ambiguous conditional stays silent, because one branch is not text
    "const a = <div className=\"rounded-full\">{ok ? 'Pro' : <Icon />}</div>",
  ],
  invalid: [
    { code: '<div className="rounded-full bg-surface">Pro</div>', errors: [{ messageId: 'pillOnStatic' }] },
    // the canonical class builder in this repository, previously invisible to the scan
    {
      code: "const a = <div className={['rounded-full', tone].filter(Boolean).join(' ')}>Pro</div>",
      errors: [{ messageId: 'pillOnStatic' }],
    },
    { code: '<View style={{ borderRadius: 999 }}><Text>Pro</Text></View>', errors: [{ messageId: 'pillOnStatic' }] },
    // a provably text expression still reads as a chip
    { code: "<div className=\"rounded-full bg-surface\">{'Pro'}</div>", errors: [{ messageId: 'pillOnStatic' }] },
    { code: '<div className="rounded-full bg-surface">{`${count} left`}</div>', errors: [{ messageId: 'pillOnStatic' }] },
    {
      code: "const s = StyleSheet.create({ badge: { borderRadius: radius.full } }); const a = <View style={s.badge}><Text>Pro</Text></View>",
      errors: [{ messageId: 'pillOnStatic' }],
    },
    // the same reference reached through the array form the kit actually writes
    {
      code: "const s = StyleSheet.create({ badge: { borderRadius: radius.full } }); const a = <View style={[s.badge, extra]}><Text>Pro</Text></View>",
      errors: [{ messageId: 'pillOnStatic' }],
    },
    // a plain object binding, not StyleSheet.create
    {
      code: "const base = { borderRadius: 9999 }; const a = <View style={base}><Text>Pro</Text></View>",
      errors: [{ messageId: 'pillOnStatic' }],
    },
  ],
})

ruleTester.run('max-button-words', rule('max-button-words'), {
  valid: [
    { code: '<PillButton>Log all</PillButton>', options: maxButtonWordsOptions },
    { code: '<PillButton>Set-up now</PillButton>', options: maxButtonWordsOptions },
    { code: '<button aria-label="Open menu" />', options: maxButtonWordsOptions },
    { code: '<Pressable accessibilityRole="button" accessibilityLabel="Open menu" />', options: maxButtonWordsOptions },
    { code: '<PillButton label="Open navigation menu" iconOnly />', options: webMaxButtonWordsOptions },
    { code: '<OptionCard label="Yes, remind me" onSelect={select} />', options: webMaxButtonWordsOptions },
    { code: '<OptionCard label="Sim, me lembre agora" onSelect={select} />', options: mobileMaxButtonWordsOptions },
    { code: '<ResultDialog title="Done!" sentence="The task is set." primaryLabel="View in Calendar" onPrimary={open} onClose={close} />', options: webMaxButtonWordsOptions },
    { code: '<ResultDialog title="Done!" sentence="The task is set." primaryLabel="View all my habits" onPrimary={open} onClose={close} />', options: mobileMaxButtonWordsOptions },
    { code: '<Button label="Open navigation menu" iconOnly={true} />', options: mobileMaxButtonWordsOptions },
    { code: '<ListRow title="Settings" action={{ icon: "trash", label: "Remove this account", onPress }} />', options: webMaxButtonWordsOptions },
    { code: '<ListRow key="mobile" title="Settings" action={{ icon: "trash", label: "Remove this account", onPress }} />', options: mobileMaxButtonWordsOptions },
    { code: "function InvoiceRow({ t }) { return <ListRow action={{ icon: 'download', label: t('upgrade.billing.invoices.downloadDated'), onPress }} /> }", options: webMaxButtonWordsOptions },
    { code: '<PillButton label="Open navigation menu" iconOnly={true} />', options: webMaxButtonWordsOptions },
    { code: '<ListRow title="Settings" accessibilityLabel="Open account settings" />', options: webMaxButtonWordsOptions },
    { code: '<ListRow key="mobile" title="Settings" accessibilityLabel="Open account settings" />', options: mobileMaxButtonWordsOptions },
    { code: '<PillButton accessibleName="Open payment settings">Change</PillButton>', options: webMaxButtonWordsOptions },
    { code: '<PillButton key="mobile" accessibleName="Open payment settings">Change</PillButton>', options: mobileMaxButtonWordsOptions },
    { code: '<Button accessibleName="Open payment settings">Change</Button>', options: webMaxButtonWordsOptions },
    { code: '<Button key="mobile" accessibleName="Open payment settings">Change</Button>', options: mobileMaxButtonWordsOptions },
    { code: '<Chip ariaLabel="Open filter options">Filters</Chip>', options: webMaxButtonWordsOptions },
    { code: '<Chip accessibilityLabel="Open filter options">Filters</Chip>', options: mobileMaxButtonWordsOptions },
    { code: '<button aria-label="Open navigation menu" />', options: webMaxButtonWordsOptions },
    { code: '<Pressable accessibilityRole="button" accessibilityLabel="Open navigation menu" />', options: mobileMaxButtonWordsOptions },
    { code: '<EmptyState description="This sentence belongs in empty state body copy" />', options: maxButtonWordsOptions },
    { code: '<Dialog><p>This sentence belongs in the dialog body</p></Dialog>', options: maxButtonWordsOptions },
    { code: 'toast("This sentence belongs in toast body copy")', options: maxButtonWordsOptions },
    { code: '<h2>This heading may use several useful words</h2>', options: maxButtonWordsOptions },
    {
      code: "const { t } = useTranslation(); const tab = <button role=\"tab\">{t('nav.progress')}</button>",
      options: maxButtonWordsOptions,
    },
    {
      code: 'const { t } = useTranslation(); const key = getKey(); const button = <PillButton>{t(key)}</PillButton>',
      options: maxButtonWordsOptions,
    },
    {
      code: "const { t } = useTranslation(); const button = <PillButton>{t('missing.locale.key')}</PillButton>",
      options: maxButtonWordsOptions,
    },
    {
      code: "const { t } = useTranslation(); const button = <PillButton>{t('habits.detail.log')}</PillButton>",
      options: maxButtonWordsOptions,
    },
    {
      code: "const { t } = useTranslation(); const button = <PillButton>{t('habits.search.count')}</PillButton>",
      options: maxButtonWordsOptions,
    },
    {
      code: "const { t } = useTranslation(); const tabs = <BottomTabBar items={[{ id: 'today', label: t('nav.today') }]} />",
      options: maxButtonWordsOptions,
    },
    {
      code: '<div>\n{/* eslint-disable-next-line rule-to-test/max-button-words -- D69 deletes this surface. */}\n<PillButton>Open all insights</PillButton>\n</div>',
      options: maxButtonWordsOptions,
    },
  ],
  invalid: [
    {
      code: '<OptionCard label="Yes please remind me later" onSelect={select} />',
      options: webMaxButtonWordsOptions,
      errors: [maxWordsError('OptionCard', 'Yes please remind me later', 'source', 5, 4)],
    },
    {
      code: '<ResultDialog title="Done!" sentence="Saved." primaryLabel="View it now in Calendar" onPrimary={open} onClose={close} />',
      options: mobileMaxButtonWordsOptions,
      errors: [maxWordsError('ResultDialog', 'View it now in Calendar', 'source', 5, 4)],
    },
    {
      code: '<PillButton>Open all insights</PillButton>',
      options: maxButtonWordsOptions,
      errors: [maxWordsError('PillButton', 'Open all insights', 'source', 3)],
    },
    {
      code: '<Button label="Open navigation menu" />',
      options: webMaxButtonWordsOptions,
      errors: [maxWordsError('Button', 'Open navigation menu', 'source', 3)],
    },
    {
      code: '<Button label="Open navigation menu" iconOnly={false} />',
      options: mobileMaxButtonWordsOptions,
      errors: [maxWordsError('Button', 'Open navigation menu', 'source', 3)],
    },
    {
      code: '<Button label="Open navigation menu" iconOnly={isIconOnly} />',
      options: webMaxButtonWordsOptions,
      errors: [maxWordsError('Button', 'Open navigation menu', 'source', 3)],
    },
    {
      code: '<Button>Open navigation menu</Button>',
      options: webMaxButtonWordsOptions,
      errors: [maxWordsError('Button', 'Open navigation menu', 'source', 3)],
    },
    {
      code: "const t = useTranslations(); const chip = <Chip>{t('chat.suggestion.exercise')}</Chip>",
      options: maxButtonWordsOptions,
      errors: [
        maxWordsError('Chip', 'Create a habit to exercise every morning', 'en', 7),
        maxWordsError('Chip', 'Criar um h\u00e1bito de exerc\u00edcio toda manh\u00e3', 'pt-BR', 7),
      ],
    },
    {
      code: "const { t } = useTranslation(); const button = <PillButton>{t('auth.signInWithGoogle')}</PillButton>",
      options: maxButtonWordsOptions,
      errors: [
        maxWordsError('PillButton', 'Continue with Google', 'en', 3),
        maxWordsError('PillButton', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: "const t = useTranslations(); const suggestions = useMemo(() => [t('chat.suggestion.exercise')], [t]); const view = suggestions.map((suggestion) => <button>{suggestion}</button>)",
      options: maxButtonWordsOptions,
      errors: [
        maxWordsError('button', 'Create a habit to exercise every morning', 'en', 7),
        maxWordsError('button', 'Criar um h\u00e1bito de exerc\u00edcio toda manh\u00e3', 'pt-BR', 7),
      ],
    },
    {
      code: "const { t } = useTranslation(); const suggestions = [t('chat.suggestion.exercise')]; const view = suggestions.map((suggestion) => <Pressable accessibilityRole=\"button\"><Text>{suggestion}</Text></Pressable>)",
      options: maxButtonWordsOptions,
      errors: [
        maxWordsError('Pressable', 'Create a habit to exercise every morning', 'en', 7),
        maxWordsError('Pressable', 'Criar um h\u00e1bito de exerc\u00edcio toda manh\u00e3', 'pt-BR', 7),
      ],
    },
    {
      code: "const { t } = useTranslation(); const control = <SegmentedControl options={[{ value: 'google', label: t('auth.signInWithGoogle') }]} />",
      options: maxButtonWordsOptions,
      errors: [
        maxWordsError('SegmentedControl', 'Continue with Google', 'en', 3),
        maxWordsError('SegmentedControl', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: "const { t } = useTranslation(); const row = <ListRow title={t('auth.signInWithGoogle')} />",
      options: maxButtonWordsOptions,
      errors: [
        maxWordsError('ListRow', 'Continue with Google', 'en', 3),
        maxWordsError('ListRow', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: '<ListRow title="Settings" action={{ label: "Remove this account", onPress }} />',
      options: webMaxButtonWordsOptions,
      errors: [maxWordsError('ListRow', 'Remove this account', 'source', 3)],
    },
    {
      code: "const t = useTranslations('auth'); const sharedView = { t }; function GoogleSignIn({ t }) { return <PillButton>{t('signInWithGoogle')}</PillButton> } const view = <GoogleSignIn {...sharedView} />",
      options: webMaxButtonWordsOptions,
      errors: [
        maxWordsError('PillButton', 'Continue with Google', 'en', 3),
        maxWordsError('PillButton', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: "const t = useTranslations('auth'); const GoogleSignIn = ({ t }) => <PillButton>{t('signInWithGoogle')}</PillButton>; const view = <GoogleSignIn t={t} />",
      options: webMaxButtonWordsOptions,
      errors: [
        maxWordsError('PillButton', 'Continue with Google', 'en', 3),
        maxWordsError('PillButton', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: "const t = useTranslations('auth'); const GoogleSignIn = function ({ t }) { return <PillButton>{t('signInWithGoogle')}</PillButton> }; const view = <GoogleSignIn t={t} />",
      options: webMaxButtonWordsOptions,
      errors: [
        maxWordsError('PillButton', 'Continue with Google', 'en', 3),
        maxWordsError('PillButton', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: "const t = useTranslations('auth'); const GoogleSignIn = function GoogleSignInImpl({ t }) { return <PillButton>{t('signInWithGoogle')}</PillButton> }; const view = <GoogleSignIn t={t} />",
      options: webMaxButtonWordsOptions,
      errors: [
        maxWordsError('PillButton', 'Continue with Google', 'en', 3),
        maxWordsError('PillButton', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
    {
      code: "const rootT = useTranslations('nav'); const t = useTranslations('auth'); const sharedView = { t }; function GoogleSignIn({ t }) { return <PillButton>{t('signInWithGoogle')}</PillButton> } const view = <GoogleSignIn t={rootT} {...sharedView} />",
      options: webMaxButtonWordsOptions,
      errors: [
        maxWordsError('PillButton', 'Continue with Google', 'en', 3),
        maxWordsError('PillButton', 'Continuar com o Google', 'pt-BR', 4),
      ],
    },
  ],
})

ruleTester.run('no-unjustified-disable', rule('no-unjustified-disable'), {
  valid: [
    '// eslint-disable-next-line no-console -- CLI output is required.\nconsole.log("ready")',
  ],
  invalid: [
    {
      code: '// eslint-disable-next-line no-console\nconsole.log("ready")',
      errors: [{ messageId: 'missingReason' }],
    },
  ],
})

ruleTester.run('no-mutating-server-auth-fetch', rule('no-mutating-server-auth-fetch'), {
  valid: [
    "serverAuthFetch(API.tags.list, { method: 'GET' })",
    "serverAuthFetch(API.checklistTemplates.list)",
    "serverAuthMutate(API.goals.delete(goalId), { method: 'DELETE' }, intendedAccountId)",
    "serverAuthFetch(API.profile.export, init)",
    "serverAuthFetch(API.profile.export, { method })",
    "serverAuthFetch(API.profile.export, { method: `${verb}` })",
    "serverPublicFetch('/api/u/ada', { method: 'POST' })",
    // KNOWN LIMIT, not intended behaviour: the rule resolves a namespace import, so
    // `serverFetch.serverAuthFetch(...)` is reported below, but it cannot tell an arbitrary
    // object's same-named method from the real one without type information. The narrowed
    // `serverAuthFetch` init type refuses a mutating method here, so the compiler catches it.
    "client.serverAuthFetch(API.goals.create, { method: 'POST' })",
  ],
  invalid: [
    {
      code: "serverAuthFetch(API.goals.delete(goalId), { method: 'DELETE' })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'DELETE' } }],
    },
    {
      code: "serverAuthFetch(API.goals.create, { method: 'POST', body: JSON.stringify(data) })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'POST' } }],
    },
    {
      code: "serverAuthFetch(API.goals.reorder, { 'method': 'PUT' })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'PUT' } }],
    },
    {
      code: "serverAuthFetch(API.profile.name, { method: 'patch' })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'PATCH' } }],
    },
    {
      code: "serverAuthFetch<ApiKeyCreateResponse>(API.apiKeys.create, { method: 'POST' })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'POST' } }],
    },
    {
      code: "serverAuthFetch(API.goals.delete(goalId), { method: 'DELETE' } as RequestInit)",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'DELETE' } }],
    },
    {
      code: "serverAuthFetch(API.goals.delete(goalId), { method: 'DELETE' } satisfies RequestInit)",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'DELETE' } }],
    },
    {
      code: 'serverAuthFetch(API.goals.delete(goalId), { method: `DELETE` })',
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'DELETE' } }],
    },
    {
      code: "serverAuthFetch(API.profile.name, { method: 'PATCH' as string })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'PATCH' } }],
    },
    {
      code:
        "import { serverAuthFetch as sf } from '@/lib/server-fetch'\n" +
        "sf(API.goals.delete(goalId), { method: 'DELETE' })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'DELETE' } }],
    },
    {
      code:
        "import * as serverFetch from '@/lib/server-fetch'\n" +
        "serverFetch.serverAuthFetch(API.goals.create, { method: 'POST' })",
      errors: [{ messageId: 'useServerAuthMutate', data: { method: 'POST' } }],
    },
  ],
})
