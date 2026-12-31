// What Orbit does on each screen. A scene stands on the elements of its screen, which it finds by name through the adapter of the
// stage: `title`, `hub`, `plus`, `desk`, `moon`, `cell` and the names that a screen gives. One unit is 40 points of the screen.
// An act is a function of a stage that makes the solids and returns pose(t). Each one carries a `key` that tells two acts apart, and
// `needs`, the habits whose drawings it shows.
import { blinks, bounce, hop, idle, land, toward, tour } from "./cast.js";
import { clamp, ease, mix, ring, span, spring } from "./motion.js";
import { INKS, LIGHT } from "./paint.js";
import { pathAt, SLOTS } from "./orbit-path.js";
import { envelope, gift, group, house, ice, laptop, link, LINK, pennant, slate, tick, trophy } from "./solids.js";


const breathe = (t, k = 0.018) => 1 + k * Math.sin(t * 2.1);
const add = ([x, y, z = 0], dx = 0, dy = 0, dz = 0) => [x + dx, y + dy, z + dz];
/** Orbit goes to each look for `every` seconds. The springs of the stage make the way soft. */
const around = (s, from, looks, t, every) => { if (!looks.length) return [0.55 * Math.sin(t * 0.55), -0.12 + 0.2 * Math.sin(t * 0.37)]; const l = looks[Math.floor(Math.max(0, t) / every) % looks.length]; return typeof l[0] === "number" ? l : toward(from, s.at(...l)); };
/**
 * Orbit leaves its seat for the bar when the seat leaves the top of the screen, and it comes back with the seat. The way is one jump.
 * `low` says that the seat is gone, and `target` is where Orbit stands then. It gives the place of Orbit on the way. A still picture
 * (the flat Orbit, reduced motion, a slow device) always shows the same second, so there the jump would never leave its start: Orbit is at once at the end.
 */
const toBar = (s) => {
  let base = false, told = null, leap = null, last = null;
  return (t, low, target) => {
    if (last && low !== base) leap = { from: last, t };
    if (s.exact) leap = null;
    base = low;
    if (base !== told) s.emit("home", (told = base));
    const air = leap ? span(t, leap.t, leap.t + 0.55) : 1;
    last = air < 1 ? [mix(leap.from[0], target[0], air), mix(leap.from[1], target[1], ease.soft(air)) + 6 * air * (1 - air), 0] : target;
    return last;
  };
};
/** True when the point `y` of a seat is under the top line of a screen that has a bar with its plus. A sheet covers the bar, and a seat that is not on the screen yet has no place, so Orbit stays. */
const gone = (s, seat, n, y, room) => Boolean(s.has(seat, n) && s.has("bar") && s.has("plus") && !s.has("sheet") && s.h / 2 - y < room);
const loopOf = (t, length) => ((t % length) + length) % length;

// ---------------------------------------------------------------- quiet screens: Orbit stands on the paper and reads it
/** seat: the element under Orbit. looks: [query, fx, fy, n] or [x, y]. It jumps once in each round, before the first look. */
const perch = (seat, { x = 0.82, size = 1, looks = [], every = 2.7, n = 0, dy = 0, jump = 0.42, room = "" } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.7);
  const wide = size;
  const way = toBar(s);
  return (t) => {
    const most = room ? clamp((s.at(room, 0.5, 0)[1] - s.at(room, 0.5, 1)[1]) / 2.6, 0.55, wide * 1.3) : wide;
    const seated = add(s.at(seat, x, 0, n), 0, dy);
    const base = gone(s, seat, n, seated[1], 3.4);
    size = base ? 0.42 : most;
    const side = Math.max(0, s.w / 2 - size * 1.72 - 0.05);
    const place = way(t, base, base ? add(s.at("plus"), 0, -0.4) : [clamp(seated[0], -side, side), seated[1], 0]);
    const round = Math.max(3, looks.length || 3) * every;
    const m = loopOf(t, round);
    const p = tour(m, [{ t: 0, at: place }, { t: round - 0.9, at: place, high: jump, air: 0.36 }]);
    const flying = p.i > 0 && p.since < 0.8;
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt + 0.03 * Math.sin(t * 1.3), glance: flying || m > round - 1.6 ? [0, 0.05] : around(s, add(place, 0, size), looks, m, every), blink: Math.max(idle(t, 3.9), blinks(m, round - 0.95)) });
    shadow.lay(place[0], place[1], p.at[1] - place[1]);
  };
};
const TALL = { shoe: 0.62, plant: 1.12, bottle: 1.08, book: 0.86 };
/** Orbit fills the place above the words, with the thing of the sentence next to it, and looks at each answer below. */
const guide = (sky, { name = "", looks = [], size = 1.55, thing = 2.5, every = 2.5 } = {}) => (s) => {
  const o = s.orbit();
  const g = name ? s.prop(name) : null;
  const tall = TALL[name] ?? 1;
  const half = name === "shoe" ? 0.8 : 0.5;
  const shades = [s.ground(size * 1.6), g ? s.ground(1.8) : null];
  return (t) => {
    const c = s.at(sky, 0.5, 0.9);
    const pair = Boolean(g) && s.at(sky, 0.5, 0)[1] - s.at(sky, 0.5, 1)[1] > 2.6;
    const lead = pair ? -1.5 : 0;
    const x = 1.75;
    s.fit(sky, c, pair ? x - lead + size * 1.75 + thing * half : size * 3.5, size * 2.5 + 0.5, pair ? 1.45 : 1.3, pair ? (lead - size * 1.75 + x + thing * half) / 2 : 0);
    const seen = [...(pair ? [null] : []), ...looks];
    const m = loopOf(t, Math.max(3, seen.length) * every);
    const home = add(c, lead, 0);
    const p = tour(m, [{ t: -1, at: home }, { t: Math.max(3, seen.length) * every - 0.8, at: home, high: 0.7, air: 0.4 }]);
    const eyes = s.far(add(home, 0, size));
    const now = seen[Math.floor(m / every) % Math.max(1, seen.length)];
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt + 0.03 * Math.sin(t * 1.2), glance: !seen.length || m > Math.max(3, seen.length) * every - 1.2 ? [0, 0.05] : now ? around(s, eyes, [now], 0, 1) : [0.85, -0.1], blink: idle(t, 3.7) });
    shades[0].lay(home[0], c[1], p.at[1] - c[1]);
    if (!g) return;
    g.visible = pair;
    if (pair) s.put(g, { at: [c[0] + x, c[1] + (tall * thing) / 2 + 0.05 * Math.sin(t * 1.6), 0], scale: thing, yaw: -0.3 + 0.2 * Math.sin(t * 0.8), roll: 0.04 * Math.sin(t * 1.2), pitch: 0.06 });
    shades[1].lay(c[0] + x, c[1], 0, pair ? 1 : 0.001);
  };
};
/** The thing of the sentence alone, large. Orbit is busy on the desk. */
const prize = (sky, name, { most = 4.4 } = {}) => (s) => {
  const g = s.prop(name);
  return (t) => {
    const room = s.at(sky, 0.5, 0)[1] - s.at(sky, 0.5, 1)[1];
    g.visible = room > 1.2;
    if (g.visible) s.put(g, { at: add(s.at(sky, 0.5, 0.52), 0, 0.09 * Math.sin(t * 1.5)), scale: Math.min(most, (room * 0.72) / (TALL[name] ?? 1)), yaw: -0.3 + 0.35 * Math.sin(t * 0.7), roll: 0.05 * Math.sin(t * 1.1), pitch: 0.1 });
  };
};
/** On a page with one question, Orbit stands on the words of the title and looks at the answers. */
const onTitle = (looks, { x = 0.7, size = 1.75 } = {}) => perch("title", { x, size, dy: -0.14, looks, room: "sky" });
/** Orbit walks over a row of elements: bars, days or steps. */
const walk = (query, { from = 0, to = -1, size = 0.7, beat = 0.86, rest = 2.4, high = 0.7, step = 1, happy = true, x = 0.5, last = 0 } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const many = s.many(query);
    const end = to < 0 ? many + to : Math.min(to, many - 1);
    const list = []; for (let k = from; k <= end; k += step) list.push(k);
    if (list.at(-1) !== end) list.push(end);
    const length = list.length * beat + rest + 1.1;
    // A still picture shows the end of the walk: today, or the last bar.
    const m = s.exact ? length - 1.6 : loopOf(t, length);
    const stops = list.map((k, j) => ({ t: j * beat, at: s.at(query, x, 0, k), high }));
    stops.push({ t: length, at: stops[0].at, high: 2.1, air: 0.8 });
    const p = tour(m, stops);
    const still = m - (list.length - 1) * beat;
    const glad = happy ? ease.inOut(span(still, 0.35, 0.55)) * (1 - ease.inOut(span(still, 1.5, 1.7))) : 0;
    s.act(o, { at: add(p.at, 0, last), size, seat: true, squash: p.squash * breathe(t, 0.012), tilt: p.tilt, glance: p.glance, happy: glad, blink: idle(t, 3.3), pace: 9 });
    shadow.visible = false;
  };
};

/** How fast the ring takes up a step, how many turns of the way pull it at most, and how many turns it keeps in front of it. */
const RING = { pace: 10, pull: 0.8, ahead: 2 };
/**
 * The turns of the ring of Orbit, as one motion that goes on from its angle and its speed of now. Each step of the day adds one turn in
 * its direction, also when a busy phone tells many steps at once. The pull has a limit, so a fast scroll holds one speed that the eye
 * can follow. The turns that would come too late after the scroll fall away, and only whole turns do, so the ring always stops at its
 * own angle.
 */
function turnsOfDay(s) {
  let was = s.frontIndex;
  let goal = 0;
  let now = null;
  return () => {
    const from = now?.at[0] ?? 0;
    if (s.frontIndex !== was) {
      goal += s.frontIndex - was;
      goal -= Math.sign(goal - from) * Math.ceil(Math.max(0, Math.abs(goal - from) - RING.ahead));
      was = s.frontIndex;
    }
    const aim = s.step ? from + clamp(goal - from, -RING.pull, RING.pull) : goal;
    now = s.travel(now, [aim, 0], RING.pace);
    return now.at[0];
  };
}
/**
 * The day: Orbit is the center, and a habit that has an object shows it when it comes to the front. The screen gives `hub` and one `moon`
 * for each place. `setObjects` holds one name or null for each place, and `setFront(k)` turns the ring.
 */
const dial = ({ size = 0.72, thing = 1.1, props = [] } = {}) => (s) => {
  const o = s.orbit();
  if (props.length) s.setObjects(props);
  const kept = new Map();
  const ringTurns = turnsOfDay(s);
  return (t) => {
    const front = s.frontIndex;
    const c = s.at("hub");
    const now = s.objects[front] ?? null;
    if (now && !kept.has(now)) {
      const g = s.later(now);
      if (g) kept.set(now, { g, near: 0, at: null });
    }
    for (const [name, it] of kept) {
      const to = name === now ? 1 : 0;
      it.near = s.step ? it.near + (to - it.near) * (1 - Math.exp(-s.step * 13)) : to;
      if (to) it.at = s.at("moon", 0.5, 0.5, front);
      it.g.visible = it.near > 0.04;
      if (it.g.visible) s.put(it.g, { at: add(it.at, 0, 0.04 * Math.sin(t * 1.7)), scale: thing * it.near, yaw: -0.3 + 0.22 * Math.sin(t * 0.9), roll: 0.05 * Math.sin(t * 1.3) });
    }
    const turn = ringTurns();
    const shy = loopOf(t, 9) > 7;
    s.act(o, { at: add(c, 0, 0.05 * Math.sin(t * 1.4)), size, tilt: 0.05 * Math.sin(t * 0.8), turn, squash: breathe(t), glance: shy ? [0, 0.05] : toward(c, s.at("moon", 0.5, 0.5, Math.max(front, 0))), blink: idle(t, 3.9) });
  };
};
/** Orbit in the center of a circle of days. */
const center = ({ query = "hub", size = 1.1, happy = 0, looks = [] } = {}) => (s) => {
  const o = s.orbit();
  const way = toBar(s);
  return (t) => {
    const c = s.at(query);
    const base = gone(s, query, 0, c[1] + size, 2.5);
    const at = way(t, base, base ? s.at("plus") : c);
    s.act(o, { at: add(at, 0, 0.07 * Math.sin(t * 1.3)), size: base ? 0.42 : size, happy, tilt: 0.05 * Math.sin(t * 0.8), turn: ease.inOut(span(loopOf(t, 8), 6.6, 7.6)), squash: breathe(t), glance: around(s, at, looks, t, 2.4), blink: idle(t, 3.7) });
  };
};

/** On a page with a list, the live Orbit is the one in the middle of the bar. */
const home = ({ size = 0.42 } = {}) => (s) => {
  const o = s.orbit();
  s.emit("home", true);
  return (t) => { const c = s.at("plus"); s.act(o, { at: add(c, 0, 0.05 * Math.sin(t * 1.4)), size, tilt: 0.05 * Math.sin(t * 0.8), turn: ease.inOut(span(loopOf(t, 9), 7.6, 8.6)), squash: breathe(t), glance: around(s, c, [[0, 0.05], [-0.7, 0.75], [0, 0.95], [0.7, 0.7]], t, 2.2), blink: idle(t, 3.6) }); };
};
/** One object for each answer, in its own place. Orbit stands on `stand` and looks at one after the other. */
const things = (query, names, { size = 1.15, stand = "desk", x = 0.85 } = {}) => both(...names.map((name, n) => thing(query, name, { size, n, yaw: -0.3 })), perch(stand, { x, size: 0.62, looks: names.map((_, n) => [query, 0.5, 0.5, n]) }));

// ---------------------------------------------------------------- moments
/** Orbit with the six habits in orbit round it. */
const system = (sky, { fx = 0.5, fy = 0.5, size = 1.35, rx = 3.3, ry = 1.9, slope = 0.16, thing = 1.5, turn = 9, party = false, rz = 2.4 } = {}) => (s) => {
  const o = s.orbit();
  const list = SLOTS.map((p) => s.prop(p.prop));
  const paper = party ? s.bits() : null;
  return (t) => {
    const c = s.at(sky, fx, fy);
    s.fit(sky, c, 2 * rx + 1.7, 2 * ry + 2.4, 1.1);
    const m = loopOf(t, 5.2);
    const up = party ? hop(m, 0.5, 0.42) + 0.6 * hop(m, 0.98, 0.34) : 0;
    list.forEach((g, i) => { const p = pathAt(i, t, { rx, ry, rz, slope, turn }); const k = mix(0.72, 1, (p.depth + 1) / 2); s.put(g, { at: s.shy([c[0] + p.at[0], c[1] + p.at[1], p.at[2]]), scale: thing * k, yaw: p.yaw, roll: p.roll }); });
    const beat = (t / turn) * Math.PI * 2;
    s.act(o, { at: add(c, 0, 0.06 * Math.sin(t * 1.6) + 0.6 * up), size, squash: 1 - 0.13 * (land(m, 0.94) + land(m, 1.34)) * (party ? 1 : 0) + 0.05 * up, glance: party ? [0, 0.12] : [0.62 * Math.sin(beat * 2), -0.35], happy: party ? ease.inOut(span(m, 0.3, 0.45)) * (1 - ease.inOut(span(m, 3.4, 3.6))) : 0, blink: idle(t, 3.7), tilt: 0.05 * Math.sin(t * 1.3), turn: party ? ease.inOut(span(m, 0.5, 1.3)) : 0 });
    if (paper) { paper.position.set(...s.far([c[0], c[1] + 0.6, 1.5])); paper.set(m - 0.55); }
  };
};
/** Orbit falls in, lands, says hello and jumps again. `face` holds the face at rest: happy (0 to 1), blink (0 open, 1 closed) and wide (eye height, 1 at rest). */
const hello = (sky, { fx = 0.5, fy = 0.82, size = 2.1, looks = [], face = {} } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, fx, fy);
    s.fit(sky, c, size * 3.5, size * 2.7 + 0.4);
    const m = loopOf(t, 7);
    const first = t < 1.4;
    const p = first ? tour(t, [{ t: -1, at: add(c, 0, 9) }, { t: 0.55, at: c, high: 0.2, air: 0.5 }]) : tour(m, [{ t: 0, at: c }, { t: 5.2, at: c, high: 1.1, air: 0.5 }]);
    const wave = ease.soft(span(m, 1.6, 1.9)) * (1 - ease.soft(span(m, 3, 3.3)));
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt + wave * 0.16 * Math.sin((m - 1.6) * 9), happy: Math.max(wave, face.happy ?? 0), wide: face.wide ?? 1, glance: p.since < 0.7 ? [0, -0.3] : around(s, add(c, 0, size), looks, m, 2.3), blink: Math.max(idle(t, 3.4), face.blink ?? 0), turn: first ? 0 : ease.inOut(span(m, 4.74, 5.3)) });
    // The jump changes Orbit's box, but the ground stays at the fitted landing point.
    s.where.ground = s.high / 2 - c[1] * s.unit;
    shadow.lay(c[0], c[1], p.at[1] - c[1]);
  };
};
/** Things land in a row, one after the other, and Orbit jumps over them. */
const line = (sky, { fy = 0.92, props = ["clock", "bottle", "book"], size = 1.15, thing = 1.75, gap = 2.6 } = {}) => (s) => {
  const o = s.orbit();
  const list = props.map((n) => s.prop(n));
  const shades = props.map(() => s.ground(1.6));
  const tall = { shoe: 0.62, clock: 1.0, bottle: 1.08, book: 0.86, glass: 0.95, plant: 1.12 };
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, (props.length - 1) * gap + size * 3.2, 5.4, 1.3);
    const L = 8.4;
    const m = loopOf(t, L);
    const x = (i) => (i - (props.length - 1) / 2) * gap;
    const gone = ease.in(span(m, L - 0.7, L - 0.1));
    list.forEach((g, i) => {
      const s0 = m - 0.15 - i * 0.42;
      const high = bounce(s0, 8, { gravity: 40, spring: 0.32 });
      const hit = s0 - Math.sqrt(16 / 40);
      const half = (tall[props[i]] * thing) / 2;
      s.put(g, { at: [c[0] + x(i), c[1] + half + high - gone * 7, 0], scale: thing * (s0 > 0 ? 1 : 0), yaw: 0.2 - i * 0.18, roll: 0.16 * ring(hit, 2.4, 4), pitch: 0.04 });
      if (g.habit === "clock") g.ring(0.5 * Math.sin(t * 34) * Math.exp(-(((m - 4.2) / 0.5) ** 2)));
      shades[i].lay(c[0] + x(i), c[1], high, s0 > 0 && gone < 0.1 ? 1 : 0.001);
    });
    const top = (i) => add(c, x(i), tall[props[i]] * thing - 0.05);
    // WHY: in a window the stage can stand to the right of the words. Left of the window edge then lies over the words, so Orbit appears at its place and grows.
    const beside = c[0] > 0.1 * s.w;
    const left = beside ? s.at(sky, 0, 0.5)[0] : c[0] - s.w / 2;
    const inset = beside ? size * 2.4 : size * 1.8;
    const wait = beside ? add([left, c[1], 0], inset, 1.5) : add(c, -s.w / 2 - 2.5, 1.5);
    const stand = add([left, c[1], 0], inset, 1.5);
    const stops = [{ t: -1, at: wait }, { t: 1, at: stand }, ...props.map((_, i) => ({ t: 2.1 + i * 0.95, at: top(i), high: 1.1 })), { t: L - 1, at: add(c, s.w / 2 + 2.5, 2.4), high: 1.6, air: 0.7 }];
    const p = tour(m, stops);
    const still = m - 2.1 - (props.length - 1) * 0.95;
    s.act(o, { at: p.at, size: beside ? Math.max(0.02, size * ease.out(span(m, 0, 0.7))) : size, seat: true, squash: p.squash, tilt: p.tilt, glance: p.glance, happy: ease.inOut(span(still, 0.4, 0.6)) * (1 - ease.inOut(span(still, 2, 2.2))), blink: idle(t, 3.1), pace: 9 });
  };
};
/** One habit lies on the floor. Orbit looks, pushes it up and is glad. */
const lift = (sky, { fy = 0.9, name = "plant", size = 1.25, thing = 2.1 } = {}) => (s) => {
  const o = s.orbit();
  const g = s.prop(name);
  const shades = [s.ground(size * 1.6), s.ground(2)];
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 4.6 + size * 1.75, 3.7, 1.65, (0.2 - size * 1.75) / 2);
    const L = 7.6;
    const m = loopOf(t, L);
    const fall = ease.in(span(m, L - 0.5, L));
    const up = spring(m - 2.15, { hertz: 1.5, damping: 0.34 });
    const lie = m < 2.15 ? 1 : 1 - up + fall;
    const half = (1.12 * thing) / 2;
    const roll = -1.42 * lie + 0.05 * Math.sin(t * 9) * Math.exp(-(((m - 1.7) / 0.3) ** 2));
    const x = 1.5;
    s.put(g, { at: [c[0] + x + 0.35 * lie, c[1] + mix(half, half * 0.62, clamp(lie)) + 0.55 * hop(m, 3.3, 0.4), 0], scale: thing, yaw: -0.25, roll, pitch: 0.05 });
    const near = add(c, x - 2.6, 0);
    const far = add(c, -2.2, 0);
    const p = tour(m, [{ t: -1, at: far }, { t: 1.5, at: near, high: 0.7 }, { t: 3.7, at: near, high: 0.8 }, { t: 5.6, at: far, high: 0.7 }]);
    const push = ease.wind(span(m, 1.75, 2.15)) * (1 - span(m, 2.15, 2.6));
    s.act(o, { at: add(p.at, push * 0.8), size, seat: true, squash: p.squash, tilt: p.tilt - 0.2 * push, lean: -0.12 * push, glance: m < 0.2 || m > 6.6 ? [0.3, -0.1] : toward(add(p.at, 0, size), [c[0] + x, c[1] + mix(half * 1.5, 0.3, clamp(lie))]), happy: ease.inOut(span(m, 3, 3.2)) * (1 - ease.inOut(span(m, 5, 5.2))), blink: blinks(m, 0.7, 5.8), wide: 1 + 0.2 * Math.exp(-(((m - 0.2) / 0.3) ** 2)) });
    shades[0].lay(p.at[0], c[1], p.at[1] - c[1]); shades[1].lay(c[0] + x, c[1], 0);
  };
};
/** Orbit stands next to one thing and looks after it. */
const beside = (sky, { fy = 0.9, name = "glass", size = 1.3, thing = 2, make = null, tall = 1, x = 1.7, lead = -1.7, extra = null, bob = 0, joy = 2.2, half = name === "shoe" ? 0.8 : 0.5 } = {}) => (s) => {
  const o = s.orbit();
  const g = make ? make() : s.prop(name);
  if (make) { s.scene.add(g); s.facing.push(g); }
  const shades = [s.ground(size * 1.6), s.ground(1.8)];
  const more = extra?.(s, g);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, x - lead + size * 1.75 + thing * half, Math.max(size * 2.5, tall * thing) + 0.7, 1.65, (lead - size * 1.75 + x + thing * half) / 2);
    const L = 6.4;
    const m = loopOf(t, L);
    const first = t < 1.6;
    const high = first ? bounce(t - 0.3, 8, { gravity: 40, spring: 0.34 }) : 0.6 * hop(m, joy + 0.42, 0.4);
    const roll = first ? 0.14 * ring(t - 0.95, 2.3, 4) : 0.08 * ring(m - joy - 0.82, 2.3, 4);
    s.put(g, { at: [c[0] + x, c[1] + (tall * thing) / 2 + high + bob * (0.4 + 0.25 * Math.sin(t * 1.7)), 0], scale: thing, yaw: -0.3 + 0.12 * Math.sin(t * 0.8), roll, pitch: 0.06 });
    const home = add(c, lead, 0);
    const p = tour(m, [{ t: -1, at: home }, { t: joy + 0.4, at: home, high: 0.8, air: 0.4 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: m < 0.5 || (m > 4.2 && m < 5.6) ? [-0.2, 0] : toward(add(home, 0, size), [c[0] + x, c[1] + (tall * thing) / 2]), happy: ease.inOut(span(m, joy, joy + 0.2)) * (1 - ease.inOut(span(m, 3.9, 4.1))), blink: Math.max(idle(t, 3.6), blinks(m, 4.4)) });
    shades[0].lay(home[0], c[1], p.at[1] - c[1]); shades[1].lay(c[0] + x, c[1], high);
    more?.(t, m, c);
  };
};
/** The alarm rings, and Orbit wakes. */
const alarm = (sky, { fy = 0.9, size = 1.25, thing = 2.3 } = {}) => (s) => {
  const o = s.orbit();
  const g = s.prop("clock");
  const shades = [s.ground(size * 1.6), s.ground(2)];
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 3.35 + size * 1.75 + 1.15, 4.1, 1.65, (0.95 - size * 1.75) / 2);
    const m = loopOf(t, 6);
    const loud = ease.soft(span(m, 1.4, 1.55)) * (1 - ease.soft(span(m, 2.9, 3.05)));
    s.put(g, { at: [c[0] + 1.6 + loud * 0.05 * Math.sin(t * 60), c[1] + thing * 0.5 + loud * 0.12 * Math.abs(Math.sin(t * 24)), 0], scale: thing, yaw: -0.25, roll: loud * 0.07 * Math.sin(t * 52), pitch: 0.04 });
    g.ring(loud * 0.5 * Math.sin(t * 48));
    const home = add(c, -1.75, 0);
    const p = tour(m, [{ t: -1, at: home }, { t: 1.85, at: home, high: 1.2, air: 0.42 }]);
    const nap = m < 1.4 ? 1 - ease.inOut(span(m, 1.3, 1.4)) : ease.inOut(span(m, 5.2, 5.6));
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * (1 - 0.04 * nap * (1 + Math.sin(t * 2))), tilt: p.tilt - 0.06 * nap, glance: m < 1.4 || m > 5.2 ? [0.1, -0.5] : [0.8, 0], blink: Math.max(nap, blinks(m, 3.4)), wide: 1 + 0.35 * loud, happy: ease.inOut(span(m, 3.6, 3.8)) * (1 - ease.inOut(span(m, 4.8, 5))), pace: 10 });
    shades[0].lay(home[0], c[1], p.at[1] - c[1]); shades[1].lay(c[0] + 1.6, c[1], 0);
  };
};
/** A letter: "in" brings it to Orbit, "out" sends it. */
const mail = (sky, { fy = 0.88, size = 1.5, way = "in" } = {}) => (s) => {
  const o = s.orbit();
  const e = envelope(s.world === LIGHT ? INKS.sky ?? INKS.blue : undefined); s.scene.add(e); s.facing.push(e);
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 3.3 + size * 1.75, size * 2.6 + 0.8, 1.65, (1.8 - size * 1.75) / 2);
    const L = 6;
    const m = loopOf(t, L);
    const k = way === "in" ? ease.out(span(m, 0.5, 1.9)) : ease.in(span(m, 2, 3.2));
    const side = way === "in" ? -1 : 1;
    const away = way === "in" ? 1 - k : k;
    const back = way === "in" ? ease.in(span(m, L - 0.8, L - 0.1)) : 1 - ease.out(span(m, 4.4, 5.2));
    const show = way === "in" ? 1 - back : m < 3.3 ? 1 : 1 - back;
    const hold = add(c, 1.75 + (way === "out" ? 0.9 : 0), size * 1.05);
    const far = m > 3.3 && way === "out" ? 0 : away;
    const at = [hold[0] + side * far * (s.w * 0.75) * (way === "in" ? 1 : 1), hold[1] + far * 4.4 - 4 * far * (1 - far) * 1.4, 0.4];
    s.put(e, { at: add(at, 0, 0.12 * Math.sin(t * 2.4) * (1 - far)), scale: 1.25 * show, yaw: -0.25 + far * 0.9, roll: 0.1 * Math.sin(t * 1.8) + far * -0.5, pitch: 0.08 });
    const home = add(c, -0.75, 0);
    const p = tour(m, [{ t: -1, at: home }, { t: way === "in" ? 2.45 : 1.95, at: home, high: 0.8, air: 0.4 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: show > 0.3 ? toward(add(home, 0, size), at, 0.9) : [0, 0], happy: ease.inOut(span(m, 2.3, 2.5)) * (1 - ease.inOut(span(m, 3.9, 4.1))), blink: idle(t, 3.4), pace: 8 });
    shadow.lay(home[0], c[1], p.at[1] - c[1]);
  };
};
/** A box opens and paper flies. */
const present = (sky, { fy = 0.94, size = 1.15, box = 1.35, calm = false } = {}) => (s) => {
  const o = s.orbit();
  const g = gift(); s.scene.add(g); s.facing.push(g);
  const paper = s.bits(calm ? 1 : 40, 0.17, -g.tall * box * 0.5);
  const shadow = s.ground(3);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 4.6, 5.6);
    const L = 6.8;
    const m = loopOf(t, L);
    const shake = Math.exp(-(((m - 0.95) / 0.32) ** 2)) * Math.sin(t * 42) * 0.05;
    const open = spring(m - 1.35, { hertz: 1.6, damping: 0.4 }) * (1 - ease.inOut(span(m, L - 0.8, L - 0.2)));
    s.put(g, { at: [c[0], c[1], 0], scale: box, yaw: -0.35, roll: shake, pitch: 0.12 });
    g.lid.position.set(1.35 * open, g.tall + 1.15 * open * (1 - 0.35 * open), 0); g.lid.rotation.z = -0.85 * open;
    paper.position.set(...s.far([c[0], c[1] + g.tall * box, 1.4])); paper.set(m - 1.4);
    const inside = add(c, 0, g.tall * box * 0.34);
    const top = add(c, 0, g.tall * box - 0.05);
    const p = tour(m, [{ t: -1, at: inside }, { t: 2.05, at: top, high: 2.6, air: 0.7 }]);
    const down = ease.in(span(m, L - 1.3, L - 0.9));
    s.act(o, { at: add(p.at, 0, -down * (top[1] - inside[1]), -1.2), size, seat: true, squash: p.squash, tilt: p.tilt, glance: [0, 0.1], happy: ease.inOut(span(m, 1.5, 1.7)) * (1 - ease.inOut(span(m, 4.4, 4.6))), blink: blinks(m, 4.9), turn: ease.inOut(span(m, 1.35, 2.05)) });
    o.group.visible = m > 1.3 && m < L - 0.9;
    shadow.lay(c[0], c[1], 0);
  };
};
/** Orbit on the cup. */
const cup = (sky, { fy = 0.94, size = 0.95, tall = 2.3, party = true } = {}) => (s) => {
  const o = s.orbit();
  const g = trophy(); s.scene.add(g); s.facing.push(g);
  const paper = party ? s.bits(40) : null;
  const shadow = s.ground(2.2);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 4.6, 1.24 * tall + size * 2.3 + 1.1);
    const m = loopOf(t, 6);
    s.put(g, { at: [c[0], c[1], 0], scale: tall, yaw: 0.5 * Math.sin(t * 0.7), pitch: 0.1, roll: 0.03 * ring(m - 1.3, 2, 3) });
    const top = add(c, 0, 1.24 * tall);
    const p = tour(m, [{ t: -1, at: top }, { t: 1.25, at: top, high: 1.3, air: 0.5 }]);
    s.act(o, { at: add(p.at, 0, 0, -0.2), size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: [0.4 * Math.sin(t * 0.8), 0], happy: ease.inOut(span(m, 0.75, 0.9)) * (1 - ease.inOut(span(m, 4, 4.2))), blink: idle(t, 3.6), turn: ease.inOut(span(m, 0.75, 1.3)) });
    if (paper) { paper.position.set(...s.far([top[0], top[1] + 0.8, 1.4])); paper.set(m - 1.2); }
    shadow.lay(c[0], c[1], 0);
  };
};
/** The frozen day: Orbit sleeps in the ice and is safe. */
const frost = (sky, { fy = 0.92, size = 0.95, block = 1.65, thaw = false } = {}) => (s) => {
  const o = s.orbit();
  const g = ice(); s.scene.add(g); s.facing.push(g);
  const shadow = s.ground(3);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 4.8, Math.max(1.7 * block, size * 2.2 + 1.4), 1.7);
    const m = loopOf(t, 6.4);
    const free = thaw ? ease.inOut(span(m, 1.6, 2)) * (1 - ease.inOut(span(m, 5.6, 6.2))) : 0;
    const drop = thaw ? 0 : 0;
    s.put(g, { at: [c[0], c[1] + 0.85 * block + drop, 0], scale: block * (1 - free), yaw: 0.22 * Math.sin(t * 0.6), roll: thaw ? 0.05 * Math.sin(t * 40) * Math.exp(-(((m - 1.4) / 0.25) ** 2)) : 0, pitch: 0.06 });
    const mid = add(c, 0, 0.85 * block);
    const p = tour(m, [{ t: -1, at: add(c, 0, 0) }, { t: 2.35, at: add(c, 0, 0), high: 1.3, air: 0.5 }]);
    s.act(o, { at: free > 0.05 ? add(p.at, 0, size * p.squash) : mid, size, squash: free > 0.05 ? p.squash : breathe(t, 0.01), tilt: free * p.tilt, glance: free ? [0, 0.1] : [0.5 * Math.sin(t * 0.7), -0.1], happy: free * ease.inOut(span(m, 2, 2.2)) * (1 - ease.inOut(span(m, 4.4, 4.6))), blink: idle(t, 3.2) });
    shadow.lay(c[0], c[1], 0);
  };
};
/** Two links: together, apart, or on the way. */
const chain = (sky, { fy = 0.6, size = 1.05, state = "join" } = {}) => (s) => {
  const o = s.orbit();
  const pair = [link(INKS.yellow), link(state === "cut" ? INKS.grey : INKS.blue)];
  pair.forEach((g) => { s.scene.add(g); s.facing.push(g); });
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 7.7, 5);
    const m = loopOf(t, 5.4);
    const near = state === "join" ? spring(m - 1.3, { hertz: 1.8, damping: 0.45 }) * (1 - ease.in(span(m, 4.8, 5.3))) : 0;
    const gap = state === "cut" ? 1.55 + 0.12 * Math.sin(t * 2.2) : mix(1.9, LINK * 0.62, near);
    pair.forEach((g, i) => { const side = i ? 1 : -1; s.put(g, { at: [c[0] + side * gap, c[1] + 0.08 * Math.sin(t * 1.9 + i * 2), i ? 0.05 : 0], scale: 1.25, yaw: i ? 0.9 : -0.35, roll: side * (state === "cut" ? 0.28 : 0.1 * (1 - near)), pitch: 0.2 }); });
    const top = add(c, state === "cut" ? -gap : 0, 0.62);
    const rest = add(c, -gap, 0.62);
    const p = tour(m, [{ t: -1, at: rest }, { t: 2.1, at: top, high: 1.2 }, { t: 5.4, at: rest, high: 0.8 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: state === "cut" ? toward(add(top, 0, size), [c[0] + gap, c[1]]) : p.glance, happy: state === "join" ? ease.inOut(span(m, 2.4, 2.6)) * (1 - ease.inOut(span(m, 4, 4.2))) : 0, blink: idle(t, 3.3) });
    shadow.visible = false;
  };
};
/** Orbit rests until it can work again. */
const nap = (sky, { fy = 0.86, size = 1.7 } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, size * 3.4, size * 2.4);
    const m = loopOf(t, 9);
    const peek = ease.inOut(span(m, 5.4, 5.8)) * (1 - ease.inOut(span(m, 7.2, 7.7)));
    s.act(o, { at: c, size, seat: true, squash: 0.95 + 0.035 * Math.sin(t * 1.5), tilt: -0.1 + 0.03 * Math.sin(t * 1.5) + 0.08 * peek, glance: [0.5 * peek, -0.4 + 0.4 * peek], blink: 1 - 0.55 * peek, lean: 0.03 * Math.sin(t * 0.75) });
    shadow.lay(c[0], c[1], 0);
  };
};
/** Orbit works: the ring turns and it jumps on the spot. */
const busy = (sky, { fy = 0.86, size = 1.4, looks = [] } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, size * 3.4, size * 2.4 + 0.5);
    const k = loopOf(t, 0.8) / 0.8;
    const up = Math.max(0, Math.sin(Math.PI * k));
    s.act(o, { at: add(c, 0, 0.42 * up), size, seat: true, squash: 1 - 0.13 * Math.exp(-((Math.min(k, 1 - k) / 0.09) ** 2)) + 0.05 * up, tilt: 0.04 * Math.sin(t * 7.8), turn: t / 1.6, glance: looks.length ? around(s, add(c, 0, size), looks, t, 1.6) : [0.5 * Math.sin(t * 2), -0.2], blink: idle(t, 2.6) });
    shadow.lay(c[0], c[1], 0.42 * up);
  };
};
/** Orbit fell on its head, rocks, and stands up again. */
const tumble = (sky, { fy = 0.88, size = 1.6 } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, size * 3.5, size * 2.2 + 1.7);
    const L = 7;
    const m = loopOf(t, L);
    const rock = m < 2.6 ? 0.24 * Math.sin(m * 5.2) * (1 - 0.3 * m / 2.6) : 0;
    const stand = ease.inOut(span(m, 2.75, 3.35));
    const slip = ease.in(span(m, L - 0.55, L));
    const p = tour(m, [{ t: -1, at: c }, { t: 3.35, at: c, high: 1.6, air: 0.6 }]);
    s.act(o, { at: add(p.at, rock * 1.2), size, seat: true, squash: p.squash, roll: Math.PI * (1 - stand) + rock + Math.PI * slip, glance: m < 2.6 ? [0.5 * Math.sin(m * 5.2), 0.1] : m < 4.6 ? [0, -0.3] : [0.5 * Math.sin(m * 1.6), 0], blink: blinks(m, 0.6, 1.5, 3.5, 3.75, 5.4), curious: 0.4, tilt: 0.1 * ring(m - 3.35, 2.4, 3) });
    shadow.lay(c[0], c[1], p.at[1] - c[1]);
  };
};
/** Orbit looks for the way: left, right, up, and it jumps to see farther. */
const search = (sky, { fy = 0.86, size = 1.7 } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  const looks = [[-0.95, 0], [0.95, 0.05], [0, 0.85], [-0.6, -0.6], [0.3, -0.2]];
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 2.4 + size * 3.4, size * 2.3 + 1.1);
    const m = loopOf(t, 8);
    const x = [0, -1.2, 1.2, 0];
    const p = tour(m, [{ t: -1, at: add(c, x[0]) }, { t: 1.9, at: add(c, x[1]), high: 0.8 }, { t: 3.9, at: add(c, x[2]), high: 1.2, air: 0.6 }, { t: 6.2, at: add(c, 0), high: 1, air: 0.5 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: p.since > 0.5 || !p.i ? looks[Math.floor(m / 1.6)] : p.glance, blink: idle(t, 2.9) });
    shadow.lay(p.at[0], c[1], p.at[1] - c[1]);
  };
};
/** The house comes apart into three small parts, and Orbit jumps on each. */
const split = (sky, { fy = 0.94, size = 0.75, scale = 1.35 } = {}) => (s) => {
  const o = s.orbit();
  const { group: g, slices } = house(); s.scene.add(g); s.facing.push(g);
  const shadow = s.ground(5);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, 5.6, 1.94 * scale + size * 2.3 + 0.9);
    const L = 7.4;
    const m = loopOf(t, L);
    const open = spring(m - 1.5, { hertz: 1.5, damping: 0.5 }) * (1 - ease.inOut(span(m, L - 0.9, L - 0.3)));
    slices.forEach((part, i) => { part.position.x = part.home + (i - 1) * 0.62 * open; });
    s.put(g, { at: [c[0], c[1] + 0.86 * scale, 0], scale, yaw: -0.18 + 0.05 * Math.sin(t * 0.7), pitch: 0.1 });
    const roof = (i) => add(c, (slices[i].home + (i - 1) * 0.62) * scale * 0.98, 1.94 * scale);
    const start = add(c, 0, 1.94 * scale);
    const p = tour(m, [{ t: -1, at: start }, { t: 1.5, at: start, high: 1.3, air: 0.5 }, { t: 2.7, at: roof(0), high: 0.9 }, { t: 3.6, at: roof(1), high: 0.9 }, { t: 4.5, at: roof(2), high: 0.9 }, { t: 6.4, at: start, high: 1 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash, tilt: p.tilt, glance: p.glance, happy: ease.inOut(span(m, 4.9, 5.1)) * (1 - ease.inOut(span(m, 5.8, 6))), blink: idle(t, 3.2), pace: 9 });
    shadow.lay(c[0], c[1], 0);
  };
};
/** The flag of a goal. Orbit stands at the end of the way. */
const flag = (seat, { x = 0.9, size = 0.95, n = 0, high = 1.3, side = -1.35 } = {}) => (s) => {
  const o = s.orbit();
  const g = pennant(); s.scene.add(g);
  return (t) => {
    const place = s.at(seat, x, 0, n);
    const m = loopOf(t, 6);
    s.put(g, { at: place, scale: high * spring(t - 0.3, { hertz: 1.7, damping: 0.42 }), yaw: 0.1, pitch: 0 }); g.wave(t);
    const home = add(place, side, 0);
    const p = tour(m, [{ t: -1, at: home }, { t: 2.6, at: home, high: 0.7, air: 0.4 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: m < 3.8 ? toward(add(home, 0, size), add(place, 0.5, 1.9 * high)) : [-0.5, -0.3], happy: ease.inOut(span(m, 2.2, 2.4)) * (1 - ease.inOut(span(m, 3.6, 3.8))), blink: idle(t, 3.5) });
  };
};
/** A goal as a staircase: Orbit stands on the step of today, and the flag is at the top. */
const stairs = (query, { now = 0, size = 0.5, high = 0.62 } = {}) => (s) => {
  const o = s.orbit();
  const g = pennant(); s.scene.add(g);
  return (t) => {
    const top = s.at(query, 0.5, 0, s.many(query) - 1);
    const m = loopOf(t, 7);
    s.put(g, { at: top, scale: high * spring(t - 0.5, { hertz: 1.7, damping: 0.42 }), yaw: 0.1, pitch: 0 }); g.wave(t);
    const least = s.at(query, 0, 0, 0)[0] + size * 0.85;
    const on = (step) => { const at = s.at(query, 0.5, 0, step); return [Math.max(at[0], least), at[1], at[2]]; };
    const from = on(Math.max(0, now - 1));
    const place = on(now);
    const p = tour(m, [{ t: 0, at: from }, { t: 0.9, at: place, high: 0.6 }, { t: 6.4, at: place }, { t: 7, at: from, high: 0.5 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: m < 4.6 ? toward(add(place, 0, size), add(top, 0.3, 1.1)) : [-0.4, -0.3], happy: ease.inOut(span(m, 1.5, 1.7)) * (1 - ease.inOut(span(m, 2.6, 2.8))), blink: idle(t, 3.5) });
  };
};
/** One green mark, and Orbit is glad. For each thing that is done. */
const done = (sky, { fy = 0.9, size = 1.5, inks = INKS.green } = {}) => (s) => {
  const o = s.orbit();
  const g = tick(inks); s.scene.add(g); s.facing.push(g);
  const paper = s.bits(30, 0.15);
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, size * 3.6 + 0.8, size * 2.4 + 1);
    const m = loopOf(t, 6);
    const show = spring(m - 0.9, { hertz: 2.2, damping: 0.42 }) * (1 - ease.in(span(m, 5.4, 5.8)));
    const home = add(c, -0.4, 0);
    s.put(g, { at: add(c, 1.75, size * 1.75 + 0.08 * Math.sin(t * 2)), scale: 1.65 * show, yaw: 1.2 * (1 - show), pitch: 0, roll: 0.12 });
    const p = tour(m, [{ t: -1, at: home }, { t: 1.35, at: home, high: 1.1, air: 0.45 }, { t: 2, at: home, high: 0.6, air: 0.36 }]);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t), tilt: p.tilt, glance: m < 1 ? [0.5, 0.4] : [0.1, 0.1], happy: ease.inOut(span(m, 0.95, 1.1)) * (1 - ease.inOut(span(m, 4, 4.2))), blink: idle(t, 3.3), turn: ease.inOut(span(m, 0.9, 1.4)) });
    paper.position.set(...s.far([c[0], c[1] + size * 1.6, 1.4])); paper.set(m - 0.95);
    shadow.lay(home[0], c[1], p.at[1] - c[1]);
  };
};
/** Orbit is sorry with a person after a slip: it sits low, its ring hangs, it looks down and breathes out slowly. */
const sorry = (sky, { fy = 0.88, size = 1.5 } = {}) => (s) => {
  const o = s.orbit();
  const shadow = s.ground(size * 1.6);
  return (t) => {
    const c = s.at(sky, 0.5, fy);
    s.fit(sky, c, size * 3.6, size * 2.4);
    const m = loopOf(t, 7);
    const up = ease.inOut(span(m, 4.4, 4.9)) * (1 - ease.inOut(span(m, 6, 6.6)));
    s.act(o, { at: c, size, seat: true, sad: 1 - 0.2 * up, squash: 0.99 + 0.025 * Math.sin(t * 1.4), tilt: 0.03 * Math.sin(t * 0.9), lean: 0.03 * Math.sin(t * 0.7), glance: [0.6 * Math.sin(t * 0.5), 1.4 * up], curious: 0.3, blink: idle(t, 3.6) });
    shadow.lay(c[0], c[1], 0);
  };
};
/** The things of the tiles: each tile of a question holds one habit, and Orbit jumps from tile to tile. */
const tiles = (query, names, { size = 0.62, thing = 1.35, fy = 0.44, half = 0.5 } = {}) => (s) => {
  const list = names.map((n) => s.prop(n));
  const o = s.orbit();
  const FACE = { house: -0.35, shoe: -0.5, clock: 0.12, bottle: -0.1, book: 0.35, glass: 0.1, plant: 0.4 };
  return (t) => {
    const beat = 1.9;
    const L = names.length * beat;
    const m = loopOf(t, L);
    const now = Math.floor(m / beat);
    list.forEach((g, i) => { const c = s.at(query, 0.5, fy, i); const d = m - i * beat; const on = d > 0 && d < 1.2 ? d : -1; s.put(g, { at: s.shy(add(c, 0, 0.3 * hop(on, 0.05, 0.4)), 1, 0.25), scale: thing * (1 + 0.07 * ring(on, 2.6, 4)), yaw: FACE[names[i]] + 0.12 * Math.sin(t * 0.9 + i), roll: 0.05 * Math.sin(t * 1.1 + i * 1.7), pitch: 0.1 }); if (names[i] === "clock") g.ring(on > 0 && on < 0.8 ? 0.4 * Math.sin(t * 46) : 0); });
    const seat = (i) => s.at(query, 0.8, 0, i % names.length);
    const stops = [{ t: 0, at: seat(0) }, ...names.map((_, i) => ({ t: (i + 1) * beat, at: seat(i + 1), high: 0.9, air: 0.5 }))];
    const p = tour(m, stops);
    s.act(o, { at: p.at, size, seat: true, squash: p.squash * breathe(t, 0.012), tilt: p.tilt, glance: p.since > 0.3 && m < (now + 1) * beat - 0.8 ? toward(add(p.at, 0, size), s.at(query, 0.5, fy, now)) : p.glance, blink: idle(t, 3.1), pace: 9 });
  };
};
/** Devices: the app of the computer or of the phone. */
const device = (sky, { fy = 0.92, size = 1.0, what = "laptop" } = {}) => beside(sky, { fy, size, thing: 1.05, tall: what === "laptop" ? 0 : 4.7 * 0.55, x: what === "laptop" ? 1.7 : 1.1, half: what === "laptop" ? 1.95 : 0.8, lead: -2.1, make: () => (what === "laptop" ? laptop() : (() => { const g = slate(); g.scale.setScalar(0.55); return group(g); })()) });
/** One frame of a scene, for a place that cannot move. */
const frozen = (act, t = 1) => (s) => { const p = act(s); return () => p(t); };
/** Many acts on one screen. Only one of them has Orbit. */
const both = (...acts) => (s) => { const poses = acts.map((a) => a(s)); return (t) => poses.forEach((p) => p(t)); };
/** Orbit next to the flag of an end. */
const goalFlag = (sky, o = {}) => beside(sky, { make: pennant, tall: 0, thing: 1.45, x: 0.9, half: 1.3, extra: (s, g) => (t) => g.wave(t), ...o });
/** A thing alone, on an element. */
const thing = (query, name, { fx = 0.5, fy = 0.5, size = 1.4, yaw = -0.2, n = 0, drop = 0 } = {}) => (s) => {
  const g = s.prop(name);
  return (t) => {
    const c = s.at(query, fx, fy, n);
    // The size of a scene next to it must not move this thing.
    const grow = s.grow;
    s.grow = null;
    s.put(g, { at: s.shy(add(c, 0, (drop ? bounce(t - drop, 7, { gravity: 40 }) : 0) + 0.05 * Math.sin(t * 1.6))), scale: size, yaw: yaw + 0.14 * Math.sin(t * 0.9), roll: 0.04 * Math.sin(t * 1.2), pitch: 0.1 });
    s.grow = grow;
    if (name === "clock") g.ring(0);
  };
};

// ---------------------------------------------------------------- the list of acts, with a key and the habits that each one needs
const BIN = ["shoe", "clock", "bottle", "book", "glass", "plant"];
const needs = (names) => names.filter((n) => BIN.includes(n));
const NEEDS = {
  guide: (sky, { name = "" } = {}) => [name],
  prize: (sky, name) => [name],
  system: () => SLOTS.map((p) => p.prop),
  line: (sky, { props = ["clock", "bottle", "book"] } = {}) => props,
  lift: (sky, { name = "plant" } = {}) => [name],
  beside: (sky, { name = "glass", make = null } = {}) => (make ? [] : [name]),
  alarm: () => ["clock"],
  tiles: (query, names) => names,
  things: (query, names) => names,
  thing: (query, name) => [name],
  dial: ({ props = [] } = {}) => props.filter(Boolean),
  both: (...acts) => acts.flatMap((a) => a.needs ?? []),
  frozen: (act) => act.needs ?? [],
};
const describe = (value) => (typeof value === "function" ? (value.key ?? "fn") : value);
const define = (name, make) => (...args) => {
  const act = make(...args);
  act.key = `${name}${JSON.stringify(args.map(describe))}`;
  act.needs = [...new Set(needs(NEEDS[name]?.(...args) ?? []))];
  return act;
};
const ACTS = { perch, guide, prize, onTitle, walk, dial, center, home, things, system, hello, line, lift, beside, alarm, mail, present, cup, frost, chain, nap, busy, tumble, search, split, flag, stairs, done, sorry, tiles, device, goalFlag, thing, both, frozen };
/** Every act by name: `acts.perch("title", { looks: [...] })`. */
export const acts = Object.fromEntries(Object.entries(ACTS).map(([name, make]) => [name, define(name, make)]));
