import type { Locator, Page } from '@playwright/test'
import sharp from 'sharp'
import { expect, test } from './support'

// WHY: headless Chrome draws WebGL in software unless it may use the graphics chip, and then the app shows the flat Orbit. https://developer.chrome.com/docs/chromium/headless
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } })

const AFTER_CLOSE_MS = 1000
const INK = 60
const DRAWN = 0.04
const MOST_MOVE = 2
const SAME_SHADE = 6
const NEXT_FRAME_SECONDS = 0.06

interface Box { x: number; y: number; width: number; height: number }
interface Picture { ink: number; x: number; y: number; paper: number; at: number }

// WHY: a browser with no graphics chip, as on a CI machine, shows the flat Orbit and the emoji of each object, so the flow asks the browser the question of the scene. https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/swiftshader.md
const drawsIn3D = (page: Page) => page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true })
  if (!gl) return false
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const chip = !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return chip
})

async function waitForOrbit(page: Page) {
  if (!(await drawsIn3D(page))) {
    await expect(page.locator('[data-scene-layer] .k-scene-flat').first()).toBeVisible({ timeout: 60_000 })
    return false
  }
  await expect.poll(() => page.locator('[data-scene-layer] canvas').evaluateAll((all) => all.some((canvas) => canvas.style.opacity === '1')), { timeout: 60_000 }).toBe(true)
  await expect(page.locator('[data-scene-live]')).toHaveCount(1)
  return true
}

async function pictureOf(frame: { png: Buffer; at: number }, place: Box): Promise<Picture> {
  const { data, info } = await sharp(frame.png).extract({ left: place.x, top: place.y, width: place.width, height: place.height }).raw().toBuffer({ resolveWithObject: true })
  const at = (x: number, y: number) => (y * info.width + x) * info.channels
  const paper = [at(0, 0), at(info.width - 1, 0), at(0, info.height - 1), at(info.width - 1, info.height - 1)]
    .map((k) => [data[k]!, data[k + 1]!, data[k + 2]!] as const)
  let [inked, sumX, sumY] = [0, 0, 0]
  for (let k = 0, n = 0; k < data.length; k += info.channels, n += 1) {
    const far = Math.min(...paper.map(([r, g, b]) => Math.abs(data[k]! - r) + Math.abs(data[k + 1]! - g) + Math.abs(data[k + 2]! - b)))
    if (far <= INK) continue
    inked += 1
    sumX += n % info.width
    sumY += Math.floor(n / info.width)
  }
  return { ink: inked / (info.width * info.height), x: inked ? sumX / inked : 0, y: inked ? sumY / inked : 0, paper: paper[0]![0] + paper[0]![1] + paper[0]![2], at: frame.at }
}

// WHY: a screenshot takes longer than a frame, and the screencast gives each picture that the browser paints. https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast
async function recordPictures(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const frames: { png: Buffer; at: number }[] = []
  cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    frames.push({ png: Buffer.from(data, 'base64'), at: metadata.timestamp ?? 0 })
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => null)
  })
  const { width, height } = page.viewportSize()!
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1, maxWidth: width, maxHeight: height })
  return async () => {
    await cdp.send('Page.stopScreencast')
    await cdp.detach()
    return frames
  }
}

async function watchEmoji(page: Page, selector: string | null) {
  await page.evaluate((mark) => {
    const watch = window as unknown as { emojiFrames: number; watching: boolean }
    watch.emojiFrames = 0
    watch.watching = true
    const read = () => {
      const emoji = mark ? document.querySelector(mark) : null
      if (emoji && getComputedStyle(emoji).opacity !== '0') watch.emojiFrames += 1
      if (watch.watching) requestAnimationFrame(read)
    }
    requestAnimationFrame(read)
  }, selector)
  return () => page.evaluate(() => {
    const watch = window as unknown as { emojiFrames: number; watching: boolean }
    watch.watching = false
    return watch.emojiFrames
  })
}

async function expectObjectStays(page: Page, input: { open: Locator; place: Box; emoji: string | null; name: string }) {
  const sheet = page.getByRole('dialog')
  const emojiFrames = await watchEmoji(page, input.emoji)
  const stop = await recordPictures(page)
  await input.open.click()
  await expect(sheet).toBeVisible()
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await page.waitForTimeout(AFTER_CLOSE_MS)
  const pictures = await Promise.all((await stop()).map((frame) => pictureOf(frame, input.place)))
  const emoji = await emojiFrames()
  const empty = pictures.filter((each) => each.ink <= DRAWN).length
  // WHY: while the shade comes and goes, the soft edge of the drawing crosses the line of INK, so only two pictures under the same shade tell a move. A busy browser paints fewer pictures, so only two frames that follow each other tell it. https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/opacity
  const told = (each: Picture, before: Picture) => each.ink > DRAWN && before.ink > DRAWN && Math.abs(each.paper - before.paper) <= SAME_SHADE && each.at - before.at <= NEXT_FRAME_SECONDS
  const moves = pictures.slice(1).map((each, k) => (told(each, pictures[k]!) ? Math.hypot(each.x - pictures[k]!.x, each.y - pictures[k]!.y) : 0))
  expect(pictures.length, `${input.name}: pictures of the press`).toBeGreaterThan(20)
  expect(empty, `${input.name}: pictures with an empty place, of ${pictures.length}`).toBe(0)
  expect(emoji, `${input.name}: frames with the emoji in place of the object`).toBe(0)
  expect(Math.max(...moves), `${input.name}: the most that the object moves from one picture to the next`).toBeLessThanOrEqual(MOST_MOVE)
}

async function placeOf(target: Locator, width: number, height: number) {
  const box = (await target.boundingBox())!
  return { x: Math.round(box.x + box.width / 2 - width / 2), y: Math.round(box.y + box.height / 2 - height / 2), width, height }
}

test('the object of a habit stays at its place while a menu is open, on the page of the habit and on Today', async ({ page, today }) => {
  test.setTimeout(180_000)
  const { words } = today
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/mascot-motion', { data: { enabled: true } })).ok()).toBe(true)
  expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: null } })).ok()).toBe(true)
  const run = await page.request.post('/api/habits', { data: { title: 'Morning run', emoji: '👟', frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(run.ok()).toBe(true)
  const { id } = (await run.json()) as { id: string }

  await page.goto(`/habits/${id}`)
  const drawn = await waitForOrbit(page)
  const more = page.getByRole('button', { name: words.habits.actions.more, exact: true })
  await expect(more).toBeVisible()
  // WHY: with no graphics chip the page of a habit draws no object, so it has no place to keep under the sheet. https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/swiftshader.md
  if (drawn) await expectObjectStays(page, { open: more, place: await placeOf(page.locator('[data-scene="hub"]').first(), 90, 90), emoji: null, name: 'page of the habit' })
  await more.click()
  await expect(page.getByRole('dialog', { name: 'Morning run', exact: true }), 'the menu of the page has the name of the habit').toBeVisible()
  await page.keyboard.press('Escape')

  // WHY: a slow answer can make the proxy send the delete again, and the second one finds the habit gone. https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/404
  expect([200, 204, 404]).toContain((await page.request.delete(`/api/habits/${id}`)).status())
  expect((await page.request.post('/api/habits', { data: { title: 'Take a vitamin', emoji: '💊', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.goto('/')
  await waitForOrbit(page)
  const front = page.locator('[data-front]').first()
  await expect(front).toContainText('Take a vitamin')
  const moon = front.locator('[data-scene="moon"]')
  await expectObjectStays(page, {
    open: front.getByRole('button', { name: words.habits.actions.more, exact: true }),
    place: await placeOf(moon, 40, 40),
    emoji: drawn ? '[data-front] .k-emo[data-prop] span' : null,
    name: 'front habit of Today',
  })
})

const ROUND_MS = 9000
const NAMES = {
  oneLine: 'Tomar a vitamina com iogurte',
  twoLines: { 360: 'Tomar a vitamina com iogurte natural e mel', 390: 'Tomar a vitamina com iogurte natural e mel', 1280: 'Tomar a vitamina com iogurte natural, mel e granola depois do café da manhã na cozinha de casa, com calma' },
} as const

const minutesAgo = (minutes: number) => {
  const at = new Date(Date.now() - minutes * 60_000)
  const today = new Date()
  if (at.getDate() !== today.getDate()) return '00:00'
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
}

async function crossingsInOneRound(page: Page) {
  return page.evaluate((length) => new Promise<{ frames: number; lines: number; crossed: string[] }>((done) => {
    const view = document.querySelector('[data-testid="calendar-agenda-view"]')!
    const orbit = document.querySelector<HTMLElement>('.k-orbit-touch')!
    const crossed: string[] = []
    let frames = 0
    const until = performance.now() + length
    const wordsOf = () => [...view.querySelectorAll('h2, time, b, small, p')].flatMap((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return [...range.getClientRects()].filter((box) => box.width > 0).map((box) => ({ box, text: element.textContent }))
    })
    const line = view.querySelector('[data-scene="nowline"]')!.getBoundingClientRect()
    const title = [...view.querySelectorAll('[data-scene="hour"] b')].filter((name) => name.getBoundingClientRect().bottom <= line.top).at(-1)
    const lines = title ? Math.round(title.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(title).lineHeight)) : 0
    const read = () => {
      frames += 1
      const at = orbit.getBoundingClientRect()
      for (const { box, text } of wordsOf()) {
        if (at.left < box.right && box.left < at.right && at.top < box.bottom && box.top < at.bottom) crossed.push(`${text}: Orbit ${Math.round(at.top)}..${Math.round(at.bottom)}, word ${Math.round(box.top)}..${Math.round(box.bottom)}`)
      }
      if (performance.now() < until) requestAnimationFrame(read)
      else done({ frames, lines, crossed: [...new Set(crossed)] })
    }
    requestAnimationFrame(read)
  }), ROUND_MS)
}

for (const width of [360, 390, 1280] as const) {
  test(`Orbit on the line of now in the Agenda touches no word at ${width} wide`, async ({ page, today }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height: width > 1000 ? 800 : 844 })
    const { words } = today
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    expect((await page.request.put('/api/profile/mascot-motion', { data: { enabled: true } })).ok()).toBe(true)
    expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: null } })).ok()).toBe(true)
    for (const [kind, title, ago] of [['one line', NAMES.oneLine, 30], ['two lines', NAMES.twoLines[width], 20]] as const) {
      expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: minutesAgo(ago) } })).ok()).toBe(true)
      await page.goto('/calendar')
      await page.getByRole('radio', { name: words.calendar.view.agenda, exact: true }).or(page.getByRole('tab', { name: words.calendar.view.agenda, exact: true })).first().click()
      await expect(page.locator('[data-scene="nowline"]')).toBeVisible({ timeout: 60_000 })
      await expect(page.locator('[data-scene="hour"]').filter({ hasText: title }).first()).toBeVisible()
      await waitForOrbit(page)
      await expect(page.locator('.k-orbit-touch')).toBeVisible()
      const { frames, lines, crossed } = await crossingsInOneRound(page)
      if (kind === 'two lines') expect(lines, 'the name above the line has two lines').toBe(2)
      expect(frames, 'the round has its pictures').toBeGreaterThan(50)
      expect(crossed, `${kind}: Orbit crosses a word`).toEqual([])
    }
  })
}
