// The shared drawing kit: flat two-tone solids, a hard shadow on the page, eyes and confetti.
import * as THREE from "three";
import { paint, repaint } from "./engine/paint.js";
import { box, capsule, cut, ellipsoid, mesh, move, smooth, sphere, turn, union } from "./engine/sdf.js";

export { box, capsule, cut, ellipsoid, mesh, move, paint, repaint, smooth, sphere, turn, union, THREE };

export const group = (...parts) => { const g = new THREE.Group(); parts.flat().forEach((p) => p && g.add(p)); return g; };
export const solid = (geometry, inks, options) => new THREE.Mesh(geometry, inks.isMaterial ? inks : paint(inks, options));
export const at = (object, x = 0, y = 0, z = 0) => { object.position.set(x, y, z); return object; };
export const clay = (field, bounds, inks, options) => solid(mesh(field, bounds), inks, options);
export const flat = (color, options = {}) => new THREE.MeshBasicMaterial({ color, ...options });
export const lathe = (points, inks, segments = 64) => solid(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments), inks);
export const tube = (points, radius, inks, closed = false) => solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed), points.length * 8, radius, 12, closed), inks);

/** A plate with round corners that faces the eye. */
export function plate(width, height, radius, depth, inks, bevel = 0.02) {
  const s = new THREE.Shape();
  const [w, h, r] = [width / 2, height / 2, Math.min(radius, width / 2, height / 2)];
  s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.absarc(w - r, -h + r, r, -Math.PI / 2, 0); s.lineTo(w, h - r); s.absarc(w - r, h - r, r, 0, Math.PI / 2);
  s.lineTo(-w + r, h); s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -h + r); s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 20 });
  g.translate(0, 0, -depth / 2 + bevel);
  return solid(g, inks);
}

/** A hard shadow on the ground: one darker tone of the page. */
export function shade(radius, color, squash = 0.62) {
  const part = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), flat(color, { depthWrite: false }));
  part.rotation.x = -Math.PI / 2;
  part.scale.y = squash;
  part.renderOrder = -2;
  return part;
}

/** Turns flat ground shapes. */
export const lay = (part, y = 0.01, spin = 0) => { part.rotation.set(-Math.PI / 2, 0, spin); part.position.y = y; return part; };

/**
 * One eye that lives on a surface: white, pupil, a happy arc and a sleepy line.
 * set({ look: [x, y], open: 0..1, mood: "open" | "happy" | "sleep" })
 */
export function eye({ size = 0.2, white = "#FFFFFF", dark = "#14152B", arc = white, keep = false }) {
  const g = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.CircleGeometry(size, 48), flat(white));
  ball.scale.y = 1.18;
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(size * 0.56, 40), flat(dark));
  pupil.position.z = 0.012;
  const glint = new THREE.Mesh(new THREE.CircleGeometry(size * 0.17, 24), flat("#FFFFFF"));
  glint.position.z = 0.02;
  const open = keep ? group(pupil, glint) : group(ball, pupil, glint);
  if (keep) g.add(ball);
  const bend = (up) => {
    const points = Array.from({ length: 17 }, (_, i) => { const a = Math.PI * (i / 16); return new THREE.Vector3(Math.cos(a) * size * 0.95, Math.sin(a) * size * 0.85 * up - size * 0.3 * up, 0); });
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, size * 0.2, 10), flat(arc));
  };
  const happy = bend(1);
  const sleep = bend(-0.55);
  if (keep) for (const m of [happy, sleep]) { m.scale.setScalar(0.98); m.position.z = 0.03; }
  g.add(open, happy, sleep);
  g.set = ({ look = [0, 0], open: k = 1, mood = "open" }) => {
    open.visible = mood === "open";
    happy.visible = mood === "happy";
    sleep.visible = mood === "sleep";
    open.scale.y = Math.max(0.06, k);
    if (keep) { ball.visible = mood === "open"; ball.scale.y = 1.18 * Math.max(0.06, k); }
    pupil.position.x = look[0] * size * 0.36;
    pupil.position.y = look[1] * size * 0.46;
    glint.position.x = pupil.position.x + size * 0.2;
    glint.position.y = pupil.position.y + size * 0.24;
  };
  g.set({});
  return g;
}

/** A blink now and then, the same for the same t. */
export const blink = (t, every = 3.4, shift = 0) => { const k = ((t + shift) % every) / 0.16; return k < 1 ? Math.abs(1 - 2 * k) : 1; };

/** Small flat papers that fly from one place. set(t): seconds after the burst. */
export function confetti({ count = 60, colors, speed = 5, spread = 1.4, seed = 5, size = 0.12 }) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const g = new THREE.Group();
  const bits = Array.from({ length: count }, (_, i) => {
    const part = new THREE.Mesh(i % 3 ? new THREE.PlaneGeometry(size, size * 1.7) : new THREE.CircleGeometry(size * 0.6, 20), flat(colors[i % colors.length], { side: THREE.DoubleSide }));
    const a = rnd() * Math.PI * 2;
    g.add(part);
    return { part, v: [Math.cos(a) * spread * (0.4 + rnd()), speed * (0.6 + rnd() * 0.7), Math.sin(a) * spread * (0.4 + rnd())], spin: [rnd() * 9, rnd() * 9, rnd() * 9], drag: 0.8 + rnd() * 0.7 };
  });
  g.set = (t) => {
    g.visible = t > 0 && t < 4.5;
    if (!g.visible) return;
    for (const { part, v, spin, drag } of bits) {
      const k = (1 - Math.exp(-drag * t)) / drag;
      part.position.set(v[0] * k * 1.6, v[1] * k - 1.5 * t * t * 0.55, v[2] * k * 1.6);
      part.rotation.set(spin[0] * t, spin[1] * t, spin[2] * t);
      part.scale.setScalar(Math.max(0, Math.min(1, (4.4 - t) * 1.4)));
    }
  };
  g.set(-1);
  return g;
}
