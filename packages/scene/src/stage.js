// The stage of a screen. It owns one scene of solids, and it knows the screen only through an adapter: the size of the screen and
// the place of its elements by name. It touches no DOM, so the same code runs on the web and on the phone.
//
// adapter.size() -> { width, height }           the screen in points (CSS pixels on the web)
// adapter.measure(name, index) -> { left, top, width, height } | null   an element of the screen, from the top left of the screen
import { breathe } from "./breathe.js";
import { habit, holds, loadHabits } from "./habits.js";
import { Orbit } from "./mascot.js";
import { clamp, ease, mix, span } from "./motion.js";
import { SIZE } from "./orbit-path.js";
import { worldOf, ORANGE } from "./paint.js";
import { confetti, groundShadow, group, house } from "./solids.js";
import { Quaternion, Thing, Vector3 } from "./space.js";

const FIELD = 16;
const HALF_FIELD = Math.tan((FIELD * Math.PI) / 360);
/** One unit of a scene is 40 points of the screen, so size 1 is a planet of 80 points. */
export const UNIT = 40;
/** The smallest side of a control that a finger can press. */
export const TOUCH = 44;
const PACE = 6.5;
/** A part that goes faster than one point in a picture of 30 a second needs up to 60 pictures, in points a second. */
const FAST = 30;
/** How long the quick rate stays after the last quick step, in seconds, so a move that slows down for one picture keeps its rate. */
const FAST_AFTER = 0.1;
const CHEER = 1.5;
/** The ring of a sad Orbit hangs to the other side, in radians. */
const DROOP = -0.5;
/** The seconds of a sad moment: Orbit sinks, looks down and comes back. */
const SIGH = 2.6;
const POINTER = 2200;
const straight = new Vector3();
const seen = new Vector3();
const toFront = new Quaternion();
const corner = new Vector3();

/** How far a thing goes from its own place, in its own units. A thing that opens or flies gives its `reach`. */
function reachOf(thing) {
  let most = 0;
  thing.updateMatrixWorld();
  const [middle, own] = [new Vector3(), new Vector3().setFromMatrixPosition(thing.matrixWorld)];
  const scale = Math.max(thing.scale.x, 1e-3);
  thing.traverse(({ geometry, matrixWorld }) => {
    if (!geometry?.attributes) return;
    const { center, radius } = geometry.ball;
    const grow = matrixWorld.getMaxScaleOnAxis();
    most = Math.max(most, middle.copy(center).applyMatrix4(matrixWorld).distanceTo(own) + radius * grow);
  });
  return most / scale;
}

export class Stage {
  /**
   * adapter: see above. act: a function from `acts.js`. mode: dark, light, orange or flip, and `paper` is the paper of the screen that
   * `flip` turns over. still: the second that a screen with reduced motion shows. dry: no drawings, only the places (for a still picture).
   */
  constructor({ adapter, act, mode = "dark", paper = "dark", still = 2.4, unit = UNIT, dry = false }) {
    Object.assign(this, { adapter, script: act, unit, dry, mode, paper, still });
    this.world = worldOf(mode, paper);
    this.scene = new Thing();
    this.lens = { fov: FIELD, from: [0, 0, 1], to: [0, 0, 0] };
    this.facing = [];
    this.mind = 0;
    this.hand = [0, 0];
    this.spots = new Map();
    this.counts = new Map();
    this.listeners = {};
    this.frontIndex = 0;
    this.objects = [];
    this.asked = new Set();
    this.t = 0;
    this.step = 0;
    this.read = -1;
    this.fresh = true;
    this.wide = 0;
    this.high = 0;
    this.pointerAt = { x: 0, y: 0, at: -Infinity };
    this.near = false;
    this.loading = 0;
    this.racing = -Infinity;
    this.places = new WeakMap();
  }

  /** `orbitPlace(rect)`: where Orbit is. `home(on)`: Orbit left its seat for the bar, or came back. */
  listen(name, fn) {
    this.listeners[name] = fn;
    return this;
  }
  emit(name, value) {
    this.listeners[name]?.(value);
  }

  /** Loads the drawings that the act needs, makes the scene in short tasks, and uploads it to the renderer. */
  async build(renderer, read) {
    const needs = this.script.needs ?? [];
    this.readFile = read;
    if (needs.length) await loadHabits(needs, read);
    while (renderer && !renderer.ready) await new Promise((done) => setTimeout(done, 16));
    await breathe();
    this.size();
    this.pose = this.script(this);
    if (!renderer) return this;
    const solids = [];
    this.scene.traverse((thing) => thing.geometry && solids.push(thing));
    for (const thing of solids) {
      await breathe();
      thing.make();
      renderer.upload(thing.geometry);
    }
    return this;
  }

  /** The place of Orbit in a still picture, with no drawings and no renderer: the middle and the radius of its planet in points, or null in a scene with no Orbit. */
  settle(t = this.still) {
    if (!this.pose) {
      this.size();
      this.pose = this.script(this);
    }
    this.frame(t, { exact: true });
    if (!this.where) return null;
    const { at: [x, y], size, seat, squash } = this.where;
    return { x: this.wide / 2 + x * this.unit, y: this.high / 2 - (seat ? y + size * squash : y) * this.unit, radius: size * this.unit };
  }

  size() {
    const { width, height } = this.adapter.size();
    this.wide = width;
    this.high = height;
    this.w = width / this.unit;
    this.h = height / this.unit;
  }

  /** The layout of the screen changed: read the elements again. `for` is a number of seconds to read at each frame (a move on the way). */
  invalidate(seconds = 0) {
    this.fresh = true;
    this.counts.clear();
    this.hot = Math.max(this.hot ?? 0, this.t + seconds);
  }

  setMode(mode, paper = this.paper) {
    this.mode = mode;
    this.paper = paper;
    this.world = worldOf(mode, paper);
    this.star?.setWorld(this.world);
  }

  setFront(index) {
    if (index === this.frontIndex) return;
    this.frontIndex = index;
    this.invalidate(0.7);
  }

  /** One habit name, or null, for each place of the ring. The list changes when a sub-habit opens, and Orbit does not start again. */
  setObjects(names) {
    if (names.length === this.objects.length && names.every((name, k) => name === this.objects[k])) return;
    this.objects = [...names];
    this.invalidate(0.7);
  }

  /** A person did something good: Orbit jumps, turns its ring and smiles. */
  cheer() {
    this.glad = this.t;
    this.sorry = undefined;
  }

  /** A person logged a slip: Orbit sinks and its eyes and its ring go down for a moment. */
  sigh() {
    this.sorry = this.t;
    this.glad = undefined;
  }

  /** The pointer, in points from the top left of the screen. `null` when it leaves. */
  pointer(point) {
    if (point) Object.assign(this.pointerAt, { x: point.x, y: point.y, at: performance.now() });
    else this.pointerAt.at = -Infinity;
  }

  /**
   * One picture at the second t. `exact` says that nothing is on its way: a picture of one still second, or the first one. `top` is
   * the line of the window, in points, above which a person sees nothing of the scene: the header that the page scrolls under.
   */
  frame(t, { exact = false, top = 0 } = {}) {
    this.exact = exact;
    this.top = top;
    this.size();
    const passed = exact ? 0 : t - (this.last ?? t);
    this.passed = passed;
    this.t = t;
    this.last = t;
    this.step = passed > 0 ? Math.min(passed, 0.05) : passed < 0 ? 0.016 : 0;
    if (this.fresh || t < this.read || t - this.read > 0.4 || t < (this.hot ?? 0)) {
      this.spots.clear();
      this.counts.clear();
      this.read = t;
      this.fresh = false;
    }
    this.look();
    this.touch();
    this.pose(t, this);
    for (const thing of this.facing) if (thing.visible) this.showFront(thing);
    this.followSpeed();
  }

  /**
   * True while a part of the scene moves fast, the layout moves, the pointer is near or Orbit is glad: the scene then gets up to 60
   * pictures a second. At rest it gets 30, and a step of less than one point looks the same at 30 and at 60.
   */
  get quick() {
    const glad = this.t - (this.glad ?? -Infinity);
    const sorry = this.t - (this.sorry ?? -Infinity);
    return this.t < (this.hot ?? 0) || this.near || (glad >= 0 && glad < CHEER) || (sorry >= 0 && sorry < SIGH) || this.t < this.racing;
  }

  /** Keeps the quick rate while a part of the scene, or the ring of Orbit, goes faster than FAST. */
  followSpeed() {
    const far = this.lens.from[2];
    let most = 0;
    for (const thing of this.scene.children) {
      if (!thing.visible) continue;
      if (thing.lively) most = Infinity;
      const near = (far / (far - thing.position.z)) * this.unit;
      const size = Math.max(thing.scale.x, thing.scale.y) * near;
      const spot = [thing.position.x * near, thing.position.y * near, size, thing === this.star?.group ? this.star.ring.rotation.angles[2] : 0];
      const was = this.places.get(thing);
      this.places.set(thing, spot);
      if (was) most = Math.max(most, Math.abs(spot[0] - was[0]), Math.abs(spot[1] - was[1]), Math.abs(size - was[2]), Math.abs(spot[3] - was[3]) * size);
    }
    if (this.passed > 0 && most / this.passed > FAST) this.racing = this.t + FAST_AFTER;
  }

  /** What the last frame covers, in points of the window: { left, top, right, bottom }, or null when nothing shows. */
  extent() {
    const far = this.lens.from[2];
    let found = null;
    for (const thing of this.scene.children) {
      if (!thing.visible) continue;
      const near = (far / (far - thing.position.z)) * this.unit;
      const reach = (thing.reach ??= reachOf(thing)) * Math.max(thing.scale.x, thing.scale.y) * near;
      const [x, y] = [this.wide / 2 + thing.position.x * near, this.high / 2 - thing.position.y * near];
      found ??= { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      found.left = Math.min(found.left, x - reach);
      found.right = Math.max(found.right, x + reach);
      found.top = Math.min(found.top, y - reach);
      found.bottom = Math.max(found.bottom, y + reach);
    }
    return found;
  }

  /**
   * What a person can see of the last frame, in points of the window: the box of each visible part, closer than `extent`, with no
   * shadow. A shadow alone is a still remainder of Orbit, so it keeps no scene awake. Null when nothing shows.
   */
  seen() {
    const far = this.lens.from[2];
    let found = null;
    const walk = (thing) => {
      if (!thing.visible || thing.shade) return;
      const box = thing.geometry?.attributes ? thing.geometry.box : null;
      for (let k = 0; box && k < 8; k += 1) {
        corner.set(box[k & 1][0], box[(k >> 1) & 1][1], box[(k >> 2) & 1][2]).applyMatrix4(thing.matrixWorld);
        const near = (far / (far - corner.z)) * this.unit;
        const [x, y] = [this.wide / 2 + corner.x * near, this.high / 2 - corner.y * near];
        found ??= { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        found.left = Math.min(found.left, x);
        found.right = Math.max(found.right, x);
        found.top = Math.min(found.top, y);
        found.bottom = Math.max(found.bottom, y);
      }
      for (const child of thing.children) walk(child);
    };
    for (const thing of this.scene.children) {
      if (!thing.visible) continue;
      thing.updateMatrixWorld();
      walk(thing);
    }
    return found;
  }

  /** Draws the last frame. `width` and `height` are the pixels of the drawing buffer. `crop`: the part of the window that it holds. */
  render(renderer, width, height, crop) {
    this.drawnWith = [renderer, width, height, crop];
    renderer.render(this.scene, this.lens, width, height, { window: this.wide / this.high, crop });
  }

  /** Draws the last picture again with the objects alone, with no Orbit and no shadow of Orbit, for the still picture that a page keeps under a sheet. Null when nothing is left to draw. */
  renderObjects() {
    const { star, where } = this;
    const near = star && where && Math.max(where.size, 0.5);
    const gone = this.scene.children.filter((thing) => near && thing.visible && (thing === star.group || (thing.shade && Math.abs(thing.position.x - where.at[0]) < near && Math.abs(thing.position.y - where.at[1]) < near * 3)));
    for (const part of gone) part.visible = false;
    const left = this.seen();
    if (left) this.render(...this.drawnWith);
    for (const part of gone) part.visible = true;
    return left;
  }

  // ------------------------------------------------------------ the elements of the screen
  /** The rectangle of an element, or the whole screen when the screen has no such element. */
  rect(name, n = 0) {
    const key = `${name}|${n}`;
    let r = this.spots.get(key);
    if (r === undefined) {
      const found = this.adapter.measure(name, n);
      r = found ? [found.left, found.top, found.width, found.height] : null;
      this.spots.set(key, r);
    }
    return r ?? [0, 0, this.wide, this.high];
  }
  /** True when the screen has this element. */
  has(name, n = 0) {
    this.rect(name, n);
    return this.spots.get(`${name}|${n}`) !== null;
  }
  /** The place of a point of an element, in units of the scene. `n` takes one of many. */
  at(name, fx = 0.5, fy = 0.5, n = 0) {
    const r = this.rect(name, n);
    return [(r[0] + r[2] * fx - this.wide / 2) / this.unit, -(r[1] + r[3] * fy - this.high / 2) / this.unit, 0];
  }
  /** How many elements of this name the screen has. */
  many(name) {
    let count = this.counts.get(name);
    if (count === undefined) {
      count = 0;
      while (count < 64 && this.adapter.measure(name, count)) count += 1;
      this.counts.set(name, count);
    }
    return count;
  }

  /** Makes a scene as large as its place allows: w and h are the size of the scene in units, and the floor point stays. */
  fit(name, c, w, h, most = 1.12, mid = 0) {
    const [top, low] = [this.at(name, 0.5, 0)[1], this.at(name, 0.5, 1)[1]];
    const phone = this.wide < 1000;
    const k = clamp(Math.min((this.w - (phone ? 0.6 : 0.5)) / w, (top - low + 0.4) / h), 0.28, most * (phone ? 1.12 : 1));
    // On a phone a scene stands near its words, so the two read as one block. In a window it is in the middle.
    const spare = top - low - h * k;
    if (spare > 0 && c[1] - low < 0.3 * (top - low)) c[1] = low + spare * (phone ? 0.34 : 0.56);
    this.grow = { c, mid, k };
  }
  far([x, y, z = 0]) {
    const g = this.grow;
    return g ? [g.c[0] + (x - g.c[0] - g.mid) * g.k, g.c[1] + (y - g.c[1]) * g.k, z] : [x, y, z];
  }

  // ------------------------------------------------------------ the camera and the pointer
  /** The camera looks straight at the page, and it can turn a little. */
  look(yaw = 0, pitch = 0) {
    const far = this.h / 2 / HALF_FIELD;
    this.lens.from = [Math.sin(yaw) * Math.cos(pitch) * far, Math.sin(pitch) * far, Math.cos(yaw) * Math.cos(pitch) * far];
  }
  /** Turns a drawing so that it shows its front wherever it stands in the frame. */
  showFront(thing) {
    straight.set(...this.lens.from).normalize();
    seen.set(...this.lens.from).sub(thing.position).normalize();
    thing.quaternion.premultiply(toFront.setFromUnitVectors(straight, seen));
  }
  /** Follows the pointer. `mind` is how much the scene thinks of it, from 0 to 1. */
  touch() {
    const p = this.pointerAt;
    const near = performance.now() - p.at < POINTER && p.x > -80 && p.x < this.wide + 80 && p.y > -120 && p.y < this.high + 160;
    const soft = (rate) => 1 - Math.exp(-rate * this.step);
    this.near = near;
    this.mind = mix(this.mind, near ? 1 : 0, soft(5));
    const goal = [(p.x - this.wide / 2) / this.unit, -(p.y - this.high / 2) / this.unit];
    this.hand = near && this.mind < 0.1 ? goal : this.hand.map((v, i) => mix(v, goal[i], soft(13)));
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

  // ------------------------------------------------------------ the cast
  add(thing, { facing = false } = {}) {
    this.scene.add(thing);
    if (facing) this.facing.push(thing);
    return thing;
  }
  orbit() {
    const o = (this.star = new Orbit(this.world));
    this.add(o.group, { facing: true });
    return o;
  }
  /** One habit of the screen: shoe, clock, bottle, book, glass, plant or house. */
  prop(name) {
    if (this.dry) return this.add(Object.assign(group(), { ring: () => {} }), { facing: true });
    if (name === "house") {
      const inner = house().group;
      const all = group(inner);
      inner.scale.setScalar(0.55);
      all.ring = () => {};
      return this.add(all, { facing: true });
    }
    return this.add(habit(name), { facing: true });
  }
  /** One habit that a screen asks for while the scene runs. It is null until its drawing is here. */
  later(name) {
    if (!this.dry && name !== "house" && !holds(name)) {
      if (!this.asked.has(name)) {
        this.asked.add(name);
        this.loading += 1;
        loadHabits([name], this.readFile).catch(() => this.asked.delete(name)).finally(() => { this.loading -= 1; });
      }
      return null;
    }
    const thing = this.prop(name);
    thing.traverse((part) => part.make?.());
    return thing;
  }
  /**
   * A soft shadow under a thing that stands. lay(x, y, high, k): `high` is how far the thing is above it. The thing stands above its
   * ground, so when the ground reaches the `top` of the frame the thing is cut away, and the shadow goes with it.
   */
  ground(width = 1) {
    const shadow = this.add(groundShadow(width));
    shadow.lay = (x, y, high = 0, k = 1) => {
      const g = this.grow?.k ?? 1;
      const [a, b] = this.far([x, y]);
      const lift = high * g;
      const scale = k * g * (1 + lift * 0.12);
      const under = clamp((this.high / 2 - b * this.unit - (this.top ?? 0)) / (shadow.ink.reach[1] * scale * this.unit), 0, 1);
      shadow.visible = lift < 4 && under > 0;
      shadow.position.set(a, b, -0.5);
      shadow.scale.setScalar(scale);
      shadow.ink.opacity = this.world.shadow * Math.max(0, 1 - lift / 3.5) * under;
    };
    shadow.shade = true;
    return shadow;
  }
  /** Paper bits for a moment of joy. They stay in front. */
  bits(n = 46, size = 0.17, floor = -Infinity) {
    const colors = this.world === ORANGE ? ["#FFFFFF", "#33150A", "#F7BE45", "#B5DAF8"] : ["#ED773E", "#F7BE45", "#5C8DF0", "#5CBB80", "#9076E4", "#B5DAF8"];
    // Paper bits fly fast inside their group, so the scene keeps the quick rate while they show.
    return this.add(Object.assign(confetti({ count: n, size, speed: 6.4, spread: 2.1, colors, floor }), { lively: true }));
  }
  put(thing, { at: [x, y, z = 0], scale = 1, yaw = 0, pitch = 0.1, roll = 0 }) {
    const [fx, fy, fz] = this.far([x, y, z]);
    const k = scale * (this.grow?.k ?? 1);
    thing.visible = k > 0.01;
    thing.position.set(fx, fy, fz);
    thing.scale.setScalar(Math.max(0.001, k * (SIZE[thing.habit] ?? 1)));
    thing.quaternion.turn(pitch, yaw, roll, "ZXY");
  }

  /**
   * Moves Orbit. `seat` puts its lowest point on `at`. The eyes follow `glance`, and they follow the pointer when a person moves it.
   * A new target never moves the eyes at once: they start slowly, travel and stop slowly, and the body turns after them.
   * `pace` is the speed of that travel: 6.5 needs about 0.7 seconds from side to side.
   */
  act(o, { at, happy = 0, sad = 0, tilt = 0, squash = 1, turn = 0, size: own = 1, seat = false, glance = [0, 0], curious = 0.8, pace = PACE, ...rest }) {
    const p = this.t - (this.glad ?? -9);
    if (p >= 0 && p < 1.5) {
      const up = Math.max(0, Math.sin(Math.PI * span(p, 0.06, 0.48)));
      at = [at[0], at[1] + 0.95 * up, at[2] ?? 0];
      happy = Math.max(happy, ease.inOut(span(p, 0, 0.12)) * (1 - ease.inOut(span(p, 1.2, 1.4))));
      squash *= 1 - 0.2 * Math.exp(-(((p - 0.5) / 0.06) ** 2)) + 0.05 * up;
      turn += ease.inOut(span(p, 0.06, 0.6));
    }
    const low = this.t - (this.sorry ?? -9);
    if (low >= 0 && low < SIGH) sad = Math.max(sad, ease.inOut(span(low, 0, 0.35)) * (1 - ease.inOut(span(low, SIGH - 0.6, SIGH))));
    if (sad > 0) {
      happy *= 1 - sad;
      squash *= 1 - 0.07 * sad;
      tilt = mix(tilt, DROOP, sad);
      glance = [glance[0] * (1 - 0.8 * sad), mix(glance[1], -0.6, sad)];
    }
    const size = own * (this.grow?.k ?? 1);
    const [x, y, z = 0] = this.far(at);
    const middle = seat ? y + size * squash : y;
    this.where = { at: [x, y], size, seat, squash, rect: this.rectOf(x, middle, size) };
    const k = this.mind * curious;
    const reach = [this.hand[0] - x, this.hand[1] - middle].map((v) => v / (size * 2.2));
    const far = Math.max(1, Math.hypot(...reach));
    const goal = glance.map((v, i) => mix(v, reach[i] / far, k));
    o.eyesAt = this.travel(o.eyesAt, goal, pace);
    o.bodyAt = this.travel(o.bodyAt, goal, pace * 0.62);
    o.pose({ at: [x, middle, z], size, squash, happy, sad, tilt, turn, glance: o.eyesAt.at, look: o.bodyAt.at.map((v) => v * 0.55), moon: 0.3 * Math.sin(this.t * 1.1), ...rest });
    this.report(this.where.rect);
  }

  /** The place of Orbit in points from the top left of the screen, never smaller than a finger. */
  rectOf(x, middle, size) {
    const side = Math.max(TOUCH, 2 * size * this.unit);
    const [cx, cy] = [this.wide / 2 + x * this.unit, this.high / 2 - middle * this.unit];
    return { left: cx - side / 2, top: cy - side / 2, width: side, height: side };
  }
  report(rect) {
    const last = this.reported;
    if (last && Math.abs(last.left - rect.left) < 1 && Math.abs(last.top - rect.top) < 1 && Math.abs(last.width - rect.width) < 1) return;
    this.reported = rect;
    this.emit("orbitPlace", rect);
  }
}
