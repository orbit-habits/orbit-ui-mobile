// The cast and the stage of the page. One unit of a scene is a number of pixels, so Orbit can stand on a real card of the page.
import { View, calm, time } from "./kit/stage.js";
import { THREE, at, clay, box, group, lathe, plate, solid, tube } from "./kit/solids.js";
import { Orbit } from "./kit/engine/mascot.js";
import { clamp, ease, mix, mix3, ring, span, spring } from "./kit/engine/motion.js";
import { DARK, INKS, LIGHT, paint, showFront, softShadow } from "./kit/engine/paint.js";
import { SIZE, THING } from "./orbit-path.js";

export { THREE, at, calm, clamp, ease, group, lathe, mix, mix3, plate, ring, solid, span, spring, time, tube, DARK, INKS, LIGHT, paint, SIZE, THING };

// ---------------------------------------------------------------- the six habits, baked from the film
const { parts, bytes: text } = await fetch("media/props.json").then((r) => r.json());
const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)).buffer;
const made = {};
for (const p of parts) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Int16Array(bytes, p.p, p.count * 3), 3, true));
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(bytes, p.n, p.count * 4), 4, true));
  geometry.setIndex(new THREE.BufferAttribute(new (p.wide ? Uint32Array : Uint16Array)(bytes, p.i, p.faces), 1));
  const material = paint([`#${p.tone}`, `#${p.shade}`], { edge: p.edge, opacity: p.opacity, side: p.side, depthWrite: p.depthWrite });
  (made[p.of] ??= []).push({ geometry, material, order: p.order, swings: p.swings });
}
/** One object of the film. `ring(a)` swings the hammer of the clock. */
export function prop(name) {
  const g = new THREE.Group();
  const arm = new THREE.Group();
  arm.position.y = 0.32;
  for (const { geometry, material, order, swings } of made[name]) {
    const m = new THREE.Mesh(geometry, material);
    m.scale.setScalar(32767 / 32000);
    m.renderOrder = order;
    if (swings) m.position.y = -0.32;
    (swings ? arm : g).add(m);
  }
  g.add(arm);
  g.habit = name;
  g.ring = (a) => { arm.rotation.z = a; };
  return g;
}

// ---------------------------------------------------------------- the stage
const mouse = { x: 0, y: 0, at: -1e9 };
addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = performance.now(); }, { passive: true });
const seen = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting && !e.target.view.entered) { e.target.view.entered = true; e.target.view.start = performance.now(); } }), { threshold: 0.3 });
const found = new Map();
/** An element of the page. The cards are drawn again when the language changes, so a lost element is searched again. */
export const find = (query) => { let e = found.get(query); if (!e?.isConnected) { e = document.querySelector(query); found.set(query, e); } return e; };
/** Writes a style or a class only when it changes. */
export const css = (e, name, value) => { if (!e) return; const memo = (e.memo ??= {}); if (memo[name] === value) return; memo[name] = value; e.style.setProperty(name, value); };
export const flag = (e, name, on) => { if (!e) return; const memo = (e.memo ??= {}); if (memo[name] === on) return; memo[name] = on; e.classList.toggle(name, on); };
export const write = (e, text) => { if (e && e.textContent !== text) e.textContent = text; };

export const stages = {};
export class Stage {
  /** unit(width, height): the pixels of one unit. act(stage): makes the solids and returns pose(t). still: the time that calm mode shows. */
  constructor(id, { world = DARK, unit, act, still = 1, density = 2, fov = 16 }) {
    this.canvas = document.getElementById(id);
    this.world = world;
    this.front = [];
    this.mind = 0;
    this.hand = [0, 0];
    this.fov = fov;
    stages[id] = this;
    this.view = new View(this.canvas, {
      still, density, camera: { fov, from: [0, 0, 10], to: [0, 0, 0] },
      build: (scene) => {
        this.scene = scene;
        const pose = act(this);
        return (now) => {
          this.wide = this.canvas.clientWidth; this.high = this.canvas.clientHeight;
          this.unit = unit(this.wide, this.high);
          this.w = this.wide / this.unit; this.h = this.high / this.unit;
          this.box = this.canvas.getBoundingClientRect();
          this.t = this.hold ?? (this.view.entered || calm || time.fixed !== null ? now : 0);
          // The time since the last picture. A picture of one exact second has none, so nothing is on its way.
          const passed = this.t - (this.last ?? this.t);
          this.last = this.t;
          this.step = passed > 0 ? Math.min(passed, 0.05) : passed < 0 ? 0.016 : 0;
          this.lens();
          this.touch();
          pose(this.t, this);
          this.front.forEach((g) => g.visible && showFront(g, this.view.lens));
        };
      },
    });
    seen.observe(this.canvas);
  }

  /** The camera looks straight at the page, and it can turn a little. */
  lens(yaw = 0, pitch = 0) {
    const far = this.h / 2 / Math.tan((this.fov * Math.PI) / 360);
    // The view reads the same object after the pose, so its values change and the object stays.
    Object.assign(this.view.lens, { fov: this.fov, from: [Math.sin(yaw) * Math.cos(pitch) * far, Math.sin(pitch) * far, Math.cos(yaw) * Math.cos(pitch) * far] });
  }

  add(...things) { this.scene.add(...things); return things[0]; }
  orbit() { const o = this.star = new Orbit(); this.scene.add(o.group); this.front.push(o.group); return o; }
  prop(name) { const g = prop(name); this.scene.add(g); this.front.push(g); return g; }
  /** A soft shadow under a thing that stands. */
  ground(width = 1) { const s = softShadow({ width: width * 0.9, height: 0.08, blur: 0.26, round: true }); this.scene.add(s); s.lay = (x, y, high = 0, k = 1) => { s.visible = high < 4; s.position.set(x, y, -0.5); s.scale.setScalar(k * (1 + high * 0.12)); s.material.uniforms.opacity.value = (this.world === LIGHT ? 0.36 : 0) * Math.max(0, 1 - high / 3.5); }; return s; }

  /** The place of a point of an element, in units of the scene. */
  spot(e, fx = 0.5, fy = 0.5) {
    if (typeof e === "string") e = find(e);
    const r = e.getBoundingClientRect();
    return [(r.left + r.width * fx - this.box.left - this.wide / 2) / this.unit, -(r.top + r.height * fy - this.box.top - this.high / 2) / this.unit, 0];
  }

  touch() {
    const { left, top } = this.box;
    const near = performance.now() - mouse.at < 2200 && mouse.x > left - 80 && mouse.x < left + this.wide + 80 && mouse.y > top - 120 && mouse.y < top + this.high + 160;
    const soft = (rate) => 1 - Math.exp(-rate * this.step);
    this.mind = mix(this.mind, near ? 1 : 0, soft(5));
    const goal = [(mouse.x - left - this.wide / 2) / this.unit, -(mouse.y - top - this.high / 2) / this.unit];
    this.hand = near && this.mind < 0.1 ? goal : [mix(this.hand[0], goal[0], soft(13)), mix(this.hand[1], goal[1], soft(13))];
  }
  /** Moves a thing away from the pointer, softly. */
  shy([x, y, z], reach = 1.1, push = 0.55) {
    const [dx, dy] = [x - this.hand[0], y - this.hand[1]];
    const d = Math.hypot(dx, dy) || 1;
    const k = this.mind * push * Math.exp(-((d / reach) ** 2));
    return [x + (dx / d) * k, y + (dy / d) * k, z];
  }

  /** One step of a soft spring that never goes past its target. It gives the same path at 60 and at 120 pictures a second. */
  travel(from, goal, pace) {
    if (!goal.every(Number.isFinite)) return from ?? { at: [0, 0], speed: [0, 0] };
    if (!from || !this.step) return { at: [...goal], speed: [0, 0] };
    const fade = Math.exp(-pace * this.step);
    const next = { at: [], speed: [] };
    for (const i of [0, 1]) {
      const off = from.at[i] - goal[i];
      const push = (from.speed[i] + pace * off) * this.step;
      next.at[i] = goal[i] + (off + push) * fade;
      next.speed[i] = (from.speed[i] - pace * push) * fade;
    }
    return next;
  }

  put(g, { at: [x, y, z = 0], scale = 1, yaw = 0, pitch = 0.1, roll = 0 }) {
    g.visible = scale > 0.01;
    g.position.set(x, y, z);
    g.scale.setScalar(Math.max(0.001, scale * (g.habit ? SIZE[g.habit] : 1)));
    g.quaternion.setFromEuler(turned.set(pitch, yaw, roll, "ZXY"));
  }

  /**
   * Orbit. `seat` puts its lowest point on `at`. The eyes follow `glance`, and they follow the pointer when a person moves it.
   * A new target never moves the eyes at once: they start slowly, travel and stop slowly, and the body turns after them.
   * `pace` is the speed of that travel: 6.5 needs about 0.7 seconds from side to side.
   */
  act(o, { at: [x, y, z = 0], size = 1, squash = 1, seat = false, glance = [0, 0], curious = 0.8, pace = 6.5, ...rest }) {
    const middle = seat ? y + size * squash : y;
    const k = this.mind * curious;
    const [dx, dy] = [this.hand[0] - x, this.hand[1] - middle];
    const d = Math.hypot(dx, dy) / (size * 2.2) || 1;
    const to = [dx / (size * 2.2) / Math.max(1, d), dy / (size * 2.2) / Math.max(1, d)];
    const eyes = [mix(glance[0], to[0], k), mix(glance[1], to[1], k)];
    const way = (o.way ??= {});
    way.goal = eyes;
    way.eyes = this.travel(way.eyes, eyes, pace);
    way.body = this.travel(way.body, eyes, pace * 0.62);
    o.pose({ at: [x, middle, z], size, squash, glance: way.eyes.at, look: way.body.at.map((v) => v * 0.55), world: this.world, moon: 0.3 * Math.sin(this.t * 1.1), ...rest });
  }
}
const turned = new THREE.Euler();

// ---------------------------------------------------------------- how Orbit moves
const lid = (t, start, length = 0.16) => { const s = (t - start) / length; return s <= 0 || s >= 1 ? 0 : s < 0.4 ? ease.soft(s / 0.4) : 1 - ease.soft((s - 0.4) / 0.6); };
/** Blinks at the given times. */
export const blinks = (t, ...times) => Math.max(0, ...times.map((when) => lid(t, when)));
/** A blink now and then. */
export const idle = (t, every = 3.7, shift = 0) => lid((t + shift) % every, 0.2);
export const land = (s, when, wide = 0.06) => Math.exp(-(((s - when) / wide) ** 2));
export const hop = (s, start, length = 0.36) => Math.max(0, Math.sin(Math.PI * span(s, start, start + length)));
export const toward = (from, to, k = 0.95) => { const [x, y] = [to[0] - from[0], to[1] - from[1]]; const d = Math.max(0.6, Math.hypot(x, y)); return [clamp((x / d) * k, -1, 1), clamp((y / d) * k, -1, 1)]; };

/**
 * Orbit goes from place to place. stops: [{ t, at, high }], t is the time of each landing. The eyes go first, then the body goes
 * down, flies in an arc, lands flat and settles.
 */
export function tour(s, stops, { air = 0.46, high = 1.1 } = {}) {
  let i = 0;
  while (i < stops.length - 1 && s >= stops[i + 1].t - (stops[i + 1].air ?? air) - 0.2) i += 1;
  const [to, from, next] = [stops[i], stops[Math.max(0, i - 1)], stops[i + 1]];
  const fly = to.air ?? air;
  const go = to.t - fly;
  let [place, squash, up, tilt] = [to.at, 1, 0, 0];
  if (i && s < go) {
    place = from.at;
    squash = 1 - 0.22 * ease.out(span(s, go - 0.2, go));
  } else if (i && s < to.t) {
    const k = span(s, go, to.t);
    const h = to.high ?? high;
    up = Math.sin(Math.PI * k);
    place = [mix(from.at[0], to.at[0], k), mix(from.at[1], to.at[1], k) + 4 * h * k * (1 - k), mix(from.at[2] ?? 0, to.at[2] ?? 0, k)];
    squash = 1 + 0.12 * Math.abs(1 - 2 * k) * (k > 0.02 ? 1 : 0);
    tilt = -0.16 * up * Math.sign(to.at[0] - from.at[0]);
  } else if (i) {
    const d = s - to.t;
    squash = 1 - 0.26 * Math.exp(-7 * d) * Math.cos(19 * d);
    tilt = 0.14 * ring(d, 2.6, 4.5);
  }
  let glance = [0, -0.05];
  // In a row of quick jumps the eyes stay on the way and do not come back to the middle between two jumps.
  const row = next && next.t - to.t < 1.7;
  if (row) glance = toward(place, next.at);
  else if (i && s < to.t) glance = toward(place, to.at);
  else if (next && s > next.t - (next.air ?? air) - 0.65) glance = toward(place, next.at);
  else if (i && s - to.t < 0.7) glance = [0, -0.4];
  return { at: place, squash, up, tilt, glance, i, since: s - to.t };
}
/** The height of a thing that falls on the ground and bounces, s seconds after its start. */
export function bounce(s, from, { gravity = 26, spring: keep = 0.34 } = {}) {
  if (s <= 0) return from;
  let v = Math.sqrt(2 * gravity * from);
  let t = s - v / gravity;
  if (t < 0) return from - (gravity * s * s) / 2;
  for (let i = 0; i < 4; i += 1) { v *= keep; const length = (2 * v) / gravity; if (t < length) return v * t - (gravity * t * t) / 2; t -= length; }
  return 0;
}

// ---------------------------------------------------------------- the other solids of the page
const g2 = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
const slab = (points, depth, inks) => { const g = new THREE.ExtrudeGeometry(g2(points), { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); g.rotateY(Math.PI / 2); return solid(g, inks); };

/** A house in three slices, as a loaf: the routine of the house that Orbit splits. */
export function house() {
  const deep = 0.72;
  const wall = [[-deep, -0.85], [deep, -0.85], [deep, 0.2], [0, 0.86], [-deep, 0.2]];
  const roof = [[-deep - 0.2, 0.02], [0, 0.86], [deep + 0.2, 0.02], [deep + 0.2, 0.22], [0, 1.08], [-deep - 0.2, 0.22]];
  const wide = 0.74;
  const glass = (x, y) => group(at(plate(0.38, 0.42, 0.06, 0.06, INKS.white, 0.01), x, y, deep + 0.02), at(plate(0.28, 0.32, 0.04, 0.05, INKS.sky, 0.005), x, y, deep + 0.05));
  const slices = [-1, 0, 1].map((side) => {
    const g = group(slab(wall, wide, INKS.cream), slab(roof, wide + (side ? 0.12 : 0), INKS.orange));
    if (side) { g.children[1].position.x = side * 0.06; g.add(glass(0, -0.28)); }
    else g.add(at(plate(0.42, 0.72, 0.08, 0.08, INKS.blue, 0.015), 0, -0.49, deep + 0.02), at(solid(new THREE.SphereGeometry(0.035, 16, 12), INKS.yellow), 0.12, -0.5, deep + 0.09));
    if (side > 0) g.add(at(plate(0.24, 0.62, 0.03, 0.24, INKS.clay, 0.01), 0.05, 0.98, -0.3));
    g.home = side * wide;
    return g;
  });
  return { group: group(slices), slices };
}

export function link(inks = INKS.yellow) {
  const [r, half] = [0.36, 0.34];
  const points = [];
  for (let i = 0; i < 28; i += 1) { const a = (i / 28) * Math.PI * 2; points.push([Math.cos(a) * r + Math.sign(Math.cos(a)) * half * Math.min(1, Math.abs(Math.cos(a)) * 6), Math.sin(a) * r, 0]); }
  return solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), true), 90, 0.125, 14, true), inks);
}
export const LINK = 1.12;

export function ice() {
  const clear = paint(INKS.sky, { opacity: 0.5, side: THREE.FrontSide, depthWrite: false, edge: 0.1 });
  const block = plate(2.0, 1.7, 0.3, 1.3, clear, 0.08);
  block.renderOrder = 4;
  const shine = [[-0.62, 0.36, 0.42], [-0.44, 0.22, 0.2]].map(([x, y, l]) => { const m = solid(new THREE.CapsuleGeometry(0.05, l, 6, 12), INKS.white); m.position.set(x, y, 0.68); m.rotation.z = -0.75; m.renderOrder = 5; return m; });
  return group(block, shine);
}

export function pennant() {
  const cloth = new THREE.PlaneGeometry(1, 0.62, 18, 4);
  const mesh = solid(cloth, INKS.orange, { side: THREE.DoubleSide, edge: 0.3 });
  const home = cloth.attributes.position.array.slice();
  const pole = solid(new THREE.CapsuleGeometry(0.05, 1.9, 6, 14), INKS.grey);
  const g = group(at(pole, 0, 0.98, 0), at(mesh, 0.53, 1.6, 0), at(solid(new THREE.SphereGeometry(0.1, 20, 14), INKS.yellow), 0, 2.02, 0));
  g.wave = (t, open = 1) => {
    const p = cloth.attributes.position;
    for (let i = 0; i < p.count; i += 1) { const x = home[i * 3] + 0.5; const y = home[i * 3 + 1]; p.setXYZ(i, -0.5 + x * mix(0.25, 1, open), y * (1 - x * 0.45) - x * (1 - open) * 0.6, Math.sin(x * 6 - t * 7) * 0.13 * x); }
    p.needsUpdate = true; cloth.computeVertexNormals();
  };
  return g;
}

export function gift() {
  const [w, h] = [2.0, 1.45];
  const base = group(at(plate(w, h, 0.1, w * 0.86, INKS.purple, 0.05), 0, h / 2, 0), at(plate(0.36, h - 0.04, 0.02, w * 0.88, INKS.yellow, 0.01), 0, h / 2, 0));
  const lid = group(at(plate(w + 0.2, 0.42, 0.09, w * 0.86 + 0.2, INKS.purple, 0.05), 0, 0.21, 0), at(plate(0.38, 0.43, 0.02, w * 0.86 + 0.23, INKS.yellow, 0.01), 0, 0.21, 0));
  for (const s of [-1, 1]) {
    const loop = solid(new THREE.TorusGeometry(0.27, 0.085, 14, 40), INKS.yellow);
    loop.scale.set(1.25, 0.8, 1.2); loop.position.set(s * 0.33, 0.6, 0); loop.rotation.z = s * 0.45;
    lid.add(loop);
  }
  lid.add(at(solid(new THREE.SphereGeometry(0.15, 24, 16), INKS.yellow), 0, 0.5, 0.02));
  lid.position.y = h;
  const g = group(base, lid);
  g.lid = lid; g.tall = h;
  return g;
}

export function trophy() {
  const cup = lathe([[0, 0.55], [0.1, 0.56], [0.2, 0.62], [0.36, 0.8], [0.44, 1.05], [0.46, 1.3], [0.42, 1.3], [0.4, 1.08], [0, 0.86]], INKS.yellow, 64);
  const stem = lathe([[0, 0.24], [0.2, 0.24], [0.13, 0.32], [0.08, 0.42], [0.1, 0.58], [0, 0.6]], INKS.yellow, 48);
  const foot = plate(0.62, 0.26, 0.05, 0.5, INKS.ink, 0.03);
  const ears = [-1, 1].map((s) => { const e = solid(new THREE.TorusGeometry(0.2, 0.052, 12, 40), INKS.yellow); e.position.set(s * 0.5, 1.03, 0); e.scale.y = 1.15; return e; });
  const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? 0.075 : 0.17; return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r); }));
  const mark = solid(new THREE.ExtrudeGeometry(star, { depth: 0.05, bevelEnabled: false }), INKS.white);
  return group(cup, stem, at(foot, 0, 0.13, 0), ears, at(mark, 0, 1.05, 0.42));
}

/** A plain phone. Its glass is one flat colour, because a drawn screen would be a false screen. */
export function slate(w = 2.3, h = 4.7, glass = INKS.orange) {
  return group(plate(w, h, 0.4, 0.26, INKS.ink, 0.05), at(plate(w - 0.2, h - 0.2, 0.31, 0.03, glass, 0.005), 0, 0, 0.13));
}
export function laptop(glass = INKS.orange) {
  const lid = group(plate(2.5, 1.62, 0.12, 0.09, INKS.ink, 0.02), at(plate(2.32, 1.44, 0.06, 0.02, glass, 0.004), 0, 0, 0.05));
  return group(at(lid, 0, 0.88, -0.1), at(plate(2.9, 0.13, 0.06, 0.7, INKS.grey, 0.02), 0, 0.03, 0.2));
}
export function envelope(paper = INKS.white) {
  const line = (points) => tube(points, 0.035, INKS.orange);
  return group(plate(1.3, 0.86, 0.09, 0.1, paper, 0.02), line([[-0.6, 0.37, 0.06], [-0.3, 0.12, 0.06], [0, -0.08, 0.06], [0.3, 0.12, 0.06], [0.6, 0.37, 0.06]]));
}
export function tick(inks = INKS.green) {
  const face = solid(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 56), inks);
  face.rotation.x = Math.PI / 2;
  const path = new THREE.CurvePath();
  const [a, b, c] = [[-0.19, 0.0], [-0.05, -0.14], [0.2, 0.15]].map(([x, y]) => new THREE.Vector3(x, y, 0.1));
  path.add(new THREE.LineCurve3(a, b)); path.add(new THREE.LineCurve3(b, c));
  const mark = solid(new THREE.TubeGeometry(path, 24, 0.05, 10), INKS.white);
  const caps = [a, b, c].map((p) => { const m = solid(new THREE.SphereGeometry(0.05, 14, 10), INKS.white); m.position.copy(p); return m; });
  return group(face, mark, caps);
}
