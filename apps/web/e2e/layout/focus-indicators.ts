import { expect, type Locator, type Page } from '@playwright/test'

export async function readOutlineVisibility(target: Locator, pseudo?: '::before') {
  return target.evaluate(async (element, settings) => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const hasOutline = (style: CSSStyleDeclaration) => style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0
    const owners = [element, ...element.querySelectorAll('[data-press-fill], [data-focus-ring-owner]')]
    const owner = settings.pseudo ? { element, pseudo: settings.pseudo } : owners.flatMap((candidate) => [null, '::before', '::after'].map((pseudo) => ({ element: candidate, pseudo })))
      .find((candidate) => {
        const style = getComputedStyle(candidate.element, candidate.pseudo)
        return (!candidate.pseudo || !['none', 'normal'].includes(style.content)) && hasOutline(style)
      }) ?? { element, pseudo: null }
    const style = getComputedStyle(owner.element, owner.pseudo)
    const width = Number.parseFloat(style.outlineWidth)
    const offset = Number.parseFloat(style.outlineOffset)
    const extent = width + offset
    const bounds = owner.element.getBoundingClientRect()
    const control = owner.pseudo ? { left: bounds.left + Number.parseFloat(style.left), right: bounds.right - Number.parseFloat(style.right), top: bounds.top + Number.parseFloat(style.top), bottom: bounds.bottom - Number.parseFloat(style.bottom) } : bounds
    const radius = Math.max(0, Math.min(Number.parseFloat(style.borderTopLeftRadius), (control.right - control.left) / 2, (control.bottom - control.top) / 2) + extent)
    const outer = { left: control.left - extent, right: control.right + extent, top: control.top - extent, bottom: control.bottom + extent }
    const points = [
      { x: outer.left + radius, y: outer.top }, { x: outer.right - radius, y: outer.top },
      { x: outer.left + radius, y: outer.bottom }, { x: outer.right - radius, y: outer.bottom },
      { x: outer.left, y: outer.top + radius }, { x: outer.right, y: outer.top + radius },
      { x: outer.left, y: outer.bottom - radius }, { x: outer.right, y: outer.bottom - radius },
    ]
    for (const [centerX, centerY, start] of [
      [outer.left + radius, outer.top + radius, Math.PI],
      [outer.right - radius, outer.top + radius, Math.PI * 1.5],
      [outer.right - radius, outer.bottom - radius, 0],
      [outer.left + radius, outer.bottom - radius, Math.PI / 2],
    ] as const) {
      for (let step = 0; step <= 8; step += 1) {
        const angle = start + step * Math.PI / 16
        points.push({ x: centerX + radius * Math.cos(angle), y: centerY + radius * Math.sin(angle) })
      }
    }
    const clipMarginOf = (clipStyle: CSSStyleDeclaration) => clipStyle.overflowX === 'clip' ? Number.parseFloat(clipStyle.overflowClipMargin.split(' ').pop() ?? '') || 0 : 0
    const clippedBy: string[] = []
    if (points.some(({ x, y }) => x < -0.5 || y < -0.5 || x > innerWidth + 0.5 || y > innerHeight + 0.5)) clippedBy.push('viewport')
    for (let ancestor = owner.pseudo ? owner.element : owner.element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const ancestorStyle = getComputedStyle(ancestor)
      const clipsX = ancestorStyle.overflowX !== 'visible'
      const clipsY = ancestorStyle.overflowY !== 'visible'
      if (!clipsX && !clipsY) continue
      const clipBounds = ancestor.getBoundingClientRect()
      // WHY: overflow clip lets the ring show up to its clip margin https://developer.mozilla.org/en-US/docs/Web/CSS/overflow-clip-margin
      const margin = clipMarginOf(ancestorStyle)
      const left = clipBounds.left + ancestor.clientLeft - margin
      const top = clipBounds.top + ancestor.clientTop - margin
      const right = clipBounds.left + ancestor.clientLeft + ancestor.clientWidth + margin
      const bottom = clipBounds.top + ancestor.clientTop + ancestor.clientHeight + margin
      const clipRadius = Math.min(Number.parseFloat(ancestorStyle.borderTopLeftRadius), ancestor.clientWidth / 2, ancestor.clientHeight / 2)
      const clipped = points.some(({ x, y }) => {
        if (clipsX && (x < left - 0.5 || x > right + 0.5)) return true
        if (clipsY && (y < top - 0.5 || y > bottom + 0.5)) return true
        if (!clipsX || !clipsY || clipRadius === 0) return false
        const centerX = Math.max(left + clipRadius, Math.min(x, right - clipRadius))
        const centerY = Math.max(top + clipRadius, Math.min(y, bottom - clipRadius))
        return Math.hypot(x - centerX, y - centerY) > clipRadius + 0.5
      })
      if (clipped) clippedBy.push(ancestor.getAttribute('aria-label') ?? (ancestor.className || ancestor.tagName))
    }
    return { width, offset, visible: style.outlineStyle !== 'none' && width >= 2, clippedBy }
  }, { pseudo: pseudo ?? null })
}

export interface FieldIndicatorOptions {
  includeDescendants?: boolean
  forcedColors?: boolean
}

export async function settleFocusAnimations(target: Locator, rootSelector?: string, includeDescendants = false) {
  await target.evaluate(async (element, settings) => {
    const root = settings.rootSelector ? element.closest(settings.rootSelector) : element
    if (!root) throw new Error(`Missing field root: ${settings.rootSelector}`)
    const owners = new Set<Element>([element, ...element.querySelectorAll('[data-press-fill]')])
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) owners.add(ancestor)
    const activeCell = root.querySelector('[data-otp-cell][data-active]')
    if (activeCell) owners.add(activeCell)
    if (settings.includeDescendants) root.querySelectorAll('*').forEach((owner) => owners.add(owner))
    // WHY: `getAnimations({ subtree: false })` leaves out the `::before` and `::after` of an owner, and a habit row draws its ring on its `::before`. With reduced motion that ring starts a 0.01ms transition at opacity 0, which a slow runner reads before its next frame. https://drafts.csswg.org/web-animations-1/#dom-animatable-getanimations
    const pseudoAnimations = document.getAnimations().filter((animation) => {
      const effect = animation.effect as KeyframeEffect | null
      return Boolean(effect?.pseudoElement) && effect?.target != null && owners.has(effect.target)
    })
    const animations = new Set([...[...owners].flatMap((owner) => owner.getAnimations({ subtree: false })), ...pseudoAnimations])
    for (const animation of animations) {
      const endTime = animation.effect?.getComputedTiming().endTime
      if (typeof endTime !== 'number' || !Number.isFinite(endTime)) {
        throw new Error('Focus geometry owner has an animation without a finite end')
      }
      animation.finish()
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  }, { rootSelector, includeDescendants })
}

export async function readFieldIndicators(
  target: Locator,
  rootSelector: string,
  options: FieldIndicatorOptions = {},
): Promise<string[]> {
  await settleFocusAnimations(target, rootSelector, options.includeDescendants)
  return target.evaluate((field, settings) => {
    const root = field.closest(settings.rootSelector)
    if (!root) throw new Error(`Missing field root: ${settings.rootSelector}`)
    const perimeter = new Set<Element>()
    let current: Element | null = field
    while (current) {
      perimeter.add(current)
      if (current === root) break
      current = current.parentElement
    }
    const activeCell = root.querySelector('[data-otp-cell][data-active]')
    if (activeCell) perimeter.add(activeCell)
    field.querySelectorAll('[data-press-fill]').forEach((element) => perimeter.add(element))
    if (settings.includeDescendants) root.querySelectorAll('*').forEach((element) => perimeter.add(element))

    const paintsNothing = (element: Element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (Number.parseFloat(getComputedStyle(node).opacity) === 0) return true
      }
      return false
    }
    const paintsFill = (element: Element) => {
      const style = getComputedStyle(element)
      if (style.backgroundImage !== 'none') return true
      const channels = style.backgroundColor.match(/[\d.]+/g)
      return !!channels && (channels.length < 4 || Number(channels[3]) > 0)
    }
    const coversBox = (child: Element, owner: Element) => {
      const inner = child.getBoundingClientRect()
      const outer = owner.getBoundingClientRect()
      return inner.left <= outer.left + 0.5 && inner.top <= outer.top + 0.5
        && inner.right >= outer.right - 0.5 && inner.bottom >= outer.bottom - 0.5
    }
    const isCoveredByFill = (owner: Element) => [...owner.querySelectorAll('*')]
      .some((child) => !paintsNothing(child) && paintsFill(child) && coversBox(child, owner))

    return [...perimeter].flatMap((element) => {
      if (paintsNothing(element)) return []
      const label = element.tagName.toLowerCase()
      return [null, '::before', '::after'].flatMap((pseudo) => {
        const style = getComputedStyle(element, pseudo)
        if (pseudo && (style.content === 'none' || style.content === 'normal' || Number.parseFloat(style.opacity) === 0)) return []
        const owner = `${label}${pseudo ?? ''}`
        const visible: string[] = []
        if (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) visible.push(`${owner}:outline`)
        // WHY: box-shadow computes to none in forced colors https://www.w3.org/TR/css-color-adjust-1/#forced-colors-properties
        const rings = settings.forcedColors
          ? []
          : [...style.boxShadow.matchAll(/\b0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+(\d*\.?\d+)px\b/g)].filter((ring) => Number(ring[1]) > 0)
        const border = ['Top', 'Right', 'Bottom', 'Left'].some((side) => (style as unknown as Record<string, string>)[`border${side}Style`] !== 'none' && Number.parseFloat((style as unknown as Record<string, string>)[`border${side}Width`]!) > 0)
        // WHY: Positioned perimeter pseudo-elements paint above the control fill that can cover the element's inset ring https://github.com/orbit-habits/orbit-tickets/issues/969
        if ((rings.length > 0 || border) && (pseudo || !isCoveredByFill(element))) {
          visible.push(...rings.map(() => `${owner}:shadow`))
          if (border) visible.push(`${owner}:border`)
        }
        return visible
      })
    })
  }, { rootSelector, includeDescendants: options.includeDescendants === true, forcedColors: options.forcedColors === true })
}

export async function expectOneFieldIndicator(
  page: Page,
  target: Locator,
  rootSelector: string,
  surface: string,
  options: FieldIndicatorOptions = {},
): Promise<void> {
  await expect(target).toBeVisible()
  await target.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(target).toBeFocused()
  const indicators = await readFieldIndicators(target, rootSelector, options)
  expect(indicators, `${surface} drew ${indicators.join(', ')}`).toHaveLength(1)
}

export async function inspectFocusedRing(page: Page) {
  const target = page.locator(':focus')
  if (await target.count() !== 1) return null
  await settleFocusAnimations(target, undefined, true)
  return page.evaluate(() => {
    const focused = document.activeElement
    if (!(focused instanceof HTMLElement) || focused === document.body) return null

    const describe = (element: Element) => {
      const name = element.getAttribute('aria-label') ?? element.getAttribute('name') ?? ''
      return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${name ? `[${name}]` : ''}${typeof element.className === 'string' && element.className ? `.${element.className.split(' ').slice(0, 2).join('.')}` : ''}`
    }
    const ancestors: Element[] = []
    let parent = focused.parentElement
    for (let level = 0; level < 6 && parent; level += 1) {
      ancestors.push(parent)
      parent = parent.parentElement
    }
    // WHY: A focused field draws its bottom line in the strong ink, which is its one indicator https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-within
    const strongLineOf = (owner: Element) => {
      const probe = document.createElement('i')
      probe.style.color = 'var(--fg-1)'
      owner.append(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    }
    const indicators = [focused, ...ancestors, ...focused.querySelectorAll('*')]
      .flatMap((element) => {
        return [null, '::before', '::after'].flatMap((pseudo) => {
          const style = getComputedStyle(element, pseudo)
          if (pseudo && (style.content === 'none' || style.content === 'normal' || Number.parseFloat(style.opacity) === 0)) return []
          const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0
          const line = !pseudo && element.matches(':focus-within') && Number.parseFloat(style.borderBottomWidth) > 0 && style.borderBottomStyle !== 'none' && style.borderBottomColor === strongLineOf(element)
          return outline || line || style.boxShadow.includes('rgb(196, 83, 15)') ? [`${describe(element)}${pseudo ?? ''}`] : []
        })
      })

    return { focused: describe(focused), focusVisible: focused.matches(':focus-visible'), indicators }
  })
}

async function inspectControlRings(target: Locator, focusedControl: boolean) {
  await settleFocusAnimations(target, undefined, true)
  return target.evaluate((control, focusedControl) => {
    const bounds = control.getBoundingClientRect()
    const ancestors: Element[] = []
    for (let parent = control.parentElement, level = 0; parent; parent = parent.parentElement, level += 1) {
      const rect = parent.getBoundingClientRect()
      if (focusedControl ? level < 6 : (['top', 'right', 'bottom', 'left'] as const).every((side) => Math.abs(rect[side] - bounds[side]) <= 8)) ancestors.push(parent)
    }
    const tokenChannels = (token: string) => {
      const probe = document.createElement('span')
      probe.style.color = getComputedStyle(control).getPropertyValue(token).trim()
      probe.style.setProperty('forced-color-adjust', 'none')
      document.body.appendChild(probe)
      const channels = getComputedStyle(probe).color.match(/[\d.]+/g)?.slice(0, 3).map(Number)
      probe.remove()
      return channels
    }
    const paints = (color: string, channels: number[] | undefined) => {
      const values = color.match(/[\d.]+/g)?.map(Number)
      return channels && values && channels.every((channel, index) => channel === values[index]) && (values[3] ?? 1) > 0
    }
    // WHY: A focused field draws its bottom line in the strong ink of its own paper (a desk is the opposite paper), 3:1 against the line at rest https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
    const inkOf = (owner: Element, token: string) => {
      const probe = document.createElement('i')
      probe.style.color = `var(${token})`
      probe.style.setProperty('forced-color-adjust', 'none')
      owner.append(probe)
      const channels = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? []
      probe.remove()
      return channels
    }
    const luminance = (channels: number[]) => {
      const [red, green, blue] = channels.slice(0, 3).map((value) => { const unit = value / 255; return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4 })
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
    }
    const strongLine = (element: Element) => {
      const style = getComputedStyle(element)
      if (!control.matches('input, textarea') || !element.matches(':focus-within') || ['none', 'hidden'].includes(style.borderBottomStyle) || Number.parseFloat(style.borderBottomWidth) < 1) return false
      const ink = inkOf(element, '--fg-1')
      const paper = inkOf(element, '--bg')
      const rest = inkOf(element, '--hairline-strong')
      const alpha = rest[3] ?? 1
      const resting = rest.slice(0, 3).map((value, index) => value * alpha + paper[index]! * (1 - alpha))
      const [light, dark] = [luminance(ink), luminance(resting)].sort((first, second) => second - first)
      return ink.slice(0, 3).every((value, index) => value === (style.borderBottomColor.match(/[\d.]+/g)?.map(Number)[index])) && (light! + 0.05) / (dark! + 0.05) >= 3
    }
    // WHY: The conversation field keeps its strong line at rest and draws it in the accent ink when a key focuses it, 3:1 against the paper https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
    const accentLine = (element: Element) => {
      if (!control.matches('textarea') || !element.matches(':focus-within')) return false
      const style = getComputedStyle(element)
      const ink = inkOf(element, '--primary-text')
      const paper = inkOf(element, '--bg')
      const [light, dark] = [luminance(ink), luminance(paper)].sort((first, second) => second - first)
      const drawn = (['Top', 'Bottom'] as const).some((side) => !['none', 'hidden'].includes(style.getPropertyValue(`border-${side.toLowerCase()}-style`))
        && Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) >= 1
        && ink.slice(0, 3).every((value, index) => value === style.getPropertyValue(`border-${side.toLowerCase()}-color`).match(/[\d.]+/g)?.map(Number)[index]))
      return drawn && (light! + 0.05) / (dark! + 0.05) >= 3
    }
    const primary = tokenChannels('--primary')
    const accent = (color: string) => paints(color, primary)
    const visible = (element: Element) => {
      for (let owner: Element | null = element; owner; owner = owner.parentElement) {
        const style = getComputedStyle(owner)
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
      }
      return true
    }
    const selectedRingOwner = (element: Element) => element.matches(':is(.orbit-selection-ring[data-selected], .orbit-selection-ring[aria-checked="true"], .orbit-selection-ring[aria-pressed="true"], .orbit-selection-ring[aria-selected="true"], .chip-active)')
    const shadowRing = (element: Element, pseudo: string | null, color: string, lengths: number[]) => {
      if (lengths.length < 4 || lengths[3] === 0) return undefined
      if (lengths[2] === 0 && accent(color)) return focusedControl && !pseudo && selectedRingOwner(element) ? 'selection' : 'shadow'
      return undefined
    }
    return [control, ...control.querySelectorAll('*'), ...ancestors].flatMap((element) => {
      if (!visible(element)) return []
      return [null, '::before', '::after'].flatMap((pseudo) => {
        const style = getComputedStyle(element, pseudo)
        if (pseudo && (['none', 'normal'].includes(style.content) || Number(style.opacity) === 0)) return []
        const label = `${element.tagName.toLowerCase()}${pseudo ?? ''}`
        const rings: string[] = []
        const outlineVisible = style.outlineColor !== 'transparent' && (style.outlineColor.match(/[\d.]+/g)?.map(Number)[3] ?? 1) > 0
        if (!['none', 'hidden'].includes(style.outlineStyle) && Number.parseFloat(style.outlineWidth) > 0 && outlineVisible && (focusedControl || accent(style.outlineColor) || !pseudo && element.matches(':focus-visible'))) rings.push(`${label}:outline`)
        for (const shadow of style.boxShadow.split(/,(?![^()]*\))/)) {
          const color = shadow.match(/rgba?\([^)]*\)/)?.[0]
          const lengths = shadow.replace(/rgba?\([^)]*\)/g, '').match(/-?[\d.]+px/g)?.map(Number.parseFloat)
          const ring = color && lengths ? shadowRing(element, pseudo, color, lengths) : undefined
          if (ring) rings.push(`${label}:${ring}`)
        }
        if (focusedControl && !pseudo && (strongLine(element) || accentLine(element))) rings.push(`${label}:line`)
        if (['Top', 'Right', 'Bottom', 'Left'].some((side) => Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && !['none', 'hidden'].includes(style.getPropertyValue(`border-${side.toLowerCase()}-style`)) && accent(style.getPropertyValue(`border-${side.toLowerCase()}-color`)))) rings.push(`${label}:border`)
        return rings
      })
    })
  }, focusedControl)
}

export async function inspectControlAccentRings(target: Locator) {
  return inspectControlRings(target, false)
}

export async function inspectFocusedControlRings(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const focused = page.locator(':focus')
  if (await focused.count() !== 1) return null
  const state = await focused.evaluate((element) => ({ focused: `${element.tagName.toLowerCase()}[${element.getAttribute('aria-label') ?? element.getAttribute('name') ?? ''}].${String(element.className).split(' ').slice(0, 3).join('.')}`, focusVisible: element.matches(':focus-visible') }))
  const rings = await inspectControlRings(focused, true)
  return { ...state, indicators: rings.filter((ring) => !ring.endsWith(':selection')) }
}

export async function expectOneControlRing(control: Locator, forcedColors: boolean): Promise<void> {
  await expect(async () => {
    await expect(control).toBeFocused()
    const styles = await control.evaluate((element) => {
      for (const animation of document.getAnimations()) animation.finish()
      const controlStyle = getComputedStyle(element)
      const wrapperStyle = getComputedStyle(element.parentElement!)
      return {
        focusVisible: element.matches(':focus-visible'),
        controlOutlineStyle: controlStyle.outlineStyle,
        controlOutlineWidth: controlStyle.outlineWidth,
        controlOutlineColor: controlStyle.outlineColor,
        systemOutlineColor: (() => {
          const sample = document.createElement('span')
          sample.style.color = 'CanvasText'
          document.body.append(sample)
          const color = getComputedStyle(sample).color
          sample.remove()
          return color
        })(),
        wrapperOutlineStyle: wrapperStyle.outlineStyle,
        wrapperOutlineWidth: wrapperStyle.outlineWidth,
      }
    })
    expect(styles.focusVisible).toBe(true)
    expect(styles.controlOutlineStyle).toBe('solid')
    expect(styles.controlOutlineWidth).toBe('2px')
    expect(styles.controlOutlineColor).toBe(forcedColors ? styles.systemOutlineColor : 'rgb(196, 83, 15)')
    expect(styles.wrapperOutlineStyle === 'none' || styles.wrapperOutlineWidth === '0px').toBe(true)
  }).toPass({ timeout: 5000 })
}

export interface RingPaint {
  /** Colour that the inset box shadows and inset outlines paint in the outer 2px band, or null. */
  outer: string | null
  /** Colour that the inset box shadows and inset outlines paint in the 2px band directly inside the outer one, or null. */
  inner: string | null
  /** Colour of the outline of the target, or null when it draws none. */
  outline: string | null
}

export async function readRingPaint(target: Locator): Promise<RingPaint> {
  await settleFocusAnimations(target, undefined, true)
  return target.evaluate((owner) => {
    const layers = [owner, ...owner.querySelectorAll('*')]
      .map((element, order) => ({ element, order, zIndex: Number.parseInt(getComputedStyle(element).zIndex, 10) || 0 }))
      .sort((first, second) => first.zIndex - second.zIndex || first.order - second.order)
    const paintedAt = (depth: number) => {
      let painted: string | null = null
      for (const { element } of layers) {
        const layerStyle = getComputedStyle(element)
        const shadows = layerStyle.boxShadow.split(/,(?![^()]*\))/).map((shadow) => shadow.trim()).reverse()
        for (const shadow of shadows) {
          const color = shadow.match(/rgba?\([^)]*\)/)?.[0]
          const lengths = shadow.replace(/rgba?\([^)]*\)/g, '').match(/-?[\d.]+px/g)?.map(Number.parseFloat)
          if (color && shadow.includes('inset') && lengths && lengths.length >= 4 && lengths[0] === 0 && lengths[1] === 0 && lengths[2] === 0 && lengths[3]! > depth) painted = color
        }
        const outlineWidth = Number.parseFloat(layerStyle.outlineWidth)
        const outlineInset = -Number.parseFloat(layerStyle.outlineOffset)
        if (layerStyle.outlineStyle !== 'none' && outlineWidth > 0 && outlineInset - outlineWidth <= depth && depth < outlineInset) painted = layerStyle.outlineColor
      }
      return painted
    }
    const style = getComputedStyle(owner)
    const outlined = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0
    return { outer: paintedAt(1), inner: paintedAt(3), outline: outlined ? style.outlineColor : null }
  })
}

export async function readThemeColor(page: Page, token: '--fg-1' | '--bg' | '--primary'): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('span')
    probe.style.color = `var(${name})`
    probe.style.setProperty('forced-color-adjust', 'none')
    document.body.appendChild(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  }, token)
}
