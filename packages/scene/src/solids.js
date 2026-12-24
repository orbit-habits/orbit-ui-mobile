// The drawing kit: solids from simple shapes, and the things that more than one scene shows.
import {
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CurvePath,
  CylinderGeometry,
  ExtrudeGeometry,
  Object3D,
  LatheGeometry,
  LineCurve3,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { flat, INKS, paint } from "./paint.js";
import { mix } from "./motion.js";
import { Solid } from "./renderer.js";

export const group = (...parts) => {
  const whole = new Object3D();
  for (const part of parts.flat()) whole.add(part);
  return whole;
};
/** inks: [tone, shade] with the options of `paint`, or an ink that is made. */
export const solid = (geometry, inks, options) =>
  new Solid(geometry, Array.isArray(inks) ? paint(inks, options) : inks);
export const at = (object, x = 0, y = 0, z = 0) => {
  object.position.set(x, y, z);
  return object;
};
const curve = (points, closed) =>
  new CatmullRomCurve3(
    points.map((point) => new Vector3(...point)),
    closed,
  );
export const tube = (points, radius, inks) =>
  solid(() => new TubeGeometry(curve(points, false), points.length * 8, radius, 12, false), inks);
export const hoop = (points, radius, inks) =>
  solid(() => new TubeGeometry(curve(points, true), 90, radius, 14, true), inks);

/** A plate with round corners that faces the eye. A small corner gets few points, because nobody can see more of them. */
export function plate(width, height, radius, depth, inks, bevel = 0.02) {
  const shape = new Shape();
  const [w, h, r] = [width / 2, height / 2, Math.min(radius, width / 2, height / 2)];
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0);
  shape.lineTo(w, h - r);
  shape.absarc(w - r, h - r, r, 0, Math.PI / 2);
  shape.lineTo(-w + r, h);
  shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(-w, -h + r);
  shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  const geometry = () =>
    new ExtrudeGeometry(shape, {
      depth: Math.max(0.001, depth - bevel * 2),
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelOffset: -bevel,
      bevelSegments: Math.min(4, Math.ceil(bevel * 80)),
      curveSegments: Math.max(3, Math.min(20, Math.ceil(r * 50))),
    }).translate(0, 0, -depth / 2 + bevel);
  return solid(geometry, inks);
}

/** A soft shadow under a thing that stands. */
export function groundShadow(width) {
  const reach = [width * 0.45 + 0.572, 0.612];
  const shadow = new Solid(new PlaneGeometry(reach[0] * 2, reach[1] * 2), {
    program: "ground",
    reach,
    opacity: 0,
    clear: true,
  });
  shadow.renderOrder = -1;
  return shadow;
}

/** Small flat papers that fly from one place. set(t): seconds after the burst. A paper shrinks to nothing in the last unit above `floor`, so it never falls onto the words below. */
export function confetti({ count, colors, speed, spread, size, floor = -Infinity }) {
  let seed = 5;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const papers = [new CircleGeometry(size * 0.6, 20), new PlaneGeometry(size, size * 1.7)];
  const inks = colors.map((color) => flat(color, { twoSided: true }));
  const burst = group();
  const bits = Array.from({ length: count }, (_, i) => {
    const part = new Solid(papers[i % 3 ? 1 : 0], inks[i % inks.length]);
    const a = random() * Math.PI * 2;
    burst.add(part);
    return {
      part,
      v: [
        Math.cos(a) * spread * (0.4 + random()),
        speed * (0.6 + random() * 0.7),
        Math.sin(a) * spread * (0.4 + random()),
      ],
      spin: [random() * 9, random() * 9, random() * 9],
      drag: 0.8 + random() * 0.7,
    };
  });
  burst.set = (t) => {
    burst.visible = t > 0 && t < 4.5;
    if (!burst.visible) return;
    for (const { part, v, spin, drag } of bits) {
      const k = (1 - Math.exp(-drag * t)) / drag;
      part.position.set(v[0] * k * 1.6, v[1] * k - 0.825 * t * t, v[2] * k * 1.6);
      part.rotation.set(spin[0] * t, spin[1] * t, spin[2] * t);
      part.scale.setScalar(Math.max(0, Math.min(1, (4.4 - t) * 1.4, part.position.y - floor)));
    }
  };
  burst.set(-1);
  burst.reach = speed * 2 + spread * 2;
  return burst;
}

/** A plain phone. Its glass is one flat colour, because a drawn screen would be a false screen. */
export const slate = (w = 2.3, h = 4.7, glass = INKS.orange) =>
  group(
    plate(w, h, 0.4, 0.26, INKS.ink, 0.05),
    at(plate(w - 0.2, h - 0.2, 0.31, 0.03, glass, 0.005), 0, 0, 0.13),
  );

export const envelope = (paper = INKS.white) =>
  group(
    plate(1.3, 0.86, 0.09, 0.1, paper, 0.02),
    tube(
      [
        [-0.6, 0.37, 0.06],
        [-0.3, 0.12, 0.06],
        [0, -0.08, 0.06],
        [0.3, 0.12, 0.06],
        [0.6, 0.37, 0.06],
      ],
      0.035,
      INKS.orange,
    ),
  );

/** A round seal with a check. */
export function tick(inks = INKS.green) {
  const face = solid(() => new CylinderGeometry(0.42, 0.42, 0.14, 56), inks);
  face.rotation.x = Math.PI / 2;
  const path = new CurvePath();
  const [a, b, c] = [
    [-0.19, 0.0],
    [-0.05, -0.14],
    [0.2, 0.15],
  ].map(([x, y]) => new Vector3(x, y, 0.1));
  path.add(new LineCurve3(a, b));
  path.add(new LineCurve3(b, c));
  const mark = solid(() => new TubeGeometry(path, 24, 0.05, 10), INKS.white);
  const caps = [a, b, c].map((p) => {
    const m = solid(() => new SphereGeometry(0.05, 14, 10), INKS.white);
    m.position.copy(p);
    return m;
  });
  return group(face, mark, caps);
}

/** A body of revolution: points are [radius, height]. */
export const lathe = (points, inks, segments = 64) => solid(() => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), segments), inks);
const outline = (points) => new Shape(points.map(([x, y]) => new Vector2(x, y)));
const slab = (points, depth, inks) =>
  solid(() => new ExtrudeGeometry(outline(points), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2).rotateY(Math.PI / 2), inks);

/** A house in three slices, as a loaf: the routine of the house that Orbit splits. */
export function house() {
  const deep = 0.72;
  const wall = [[-deep, -0.85], [deep, -0.85], [deep, 0.2], [0, 0.86], [-deep, 0.2]];
  const roof = [[-deep - 0.2, 0.02], [0, 0.86], [deep + 0.2, 0.02], [deep + 0.2, 0.22], [0, 1.08], [-deep - 0.2, 0.22]];
  const wide = 0.74;
  const glass = (x, y) => group(at(plate(0.38, 0.42, 0.06, 0.06, INKS.white, 0.01), x, y, deep + 0.02), at(plate(0.28, 0.32, 0.04, 0.05, INKS.sky, 0.005), x, y, deep + 0.05));
  const slices = [-1, 0, 1].map((side) => {
    const g = group(slab(wall, wide, INKS.cream), slab(roof, wide + (side ? 0.12 : 0), INKS.orange));
    if (side) {
      g.children[1].position.x = side * 0.06;
      g.add(glass(0, -0.28));
    } else g.add(at(plate(0.42, 0.72, 0.08, 0.08, INKS.blue, 0.015), 0, -0.49, deep + 0.02), at(solid(() => new SphereGeometry(0.035, 16, 12), INKS.yellow), 0.12, -0.5, deep + 0.09));
    if (side > 0) g.add(at(plate(0.24, 0.62, 0.03, 0.24, INKS.clay, 0.01), 0.05, 0.98, -0.3));
    g.home = side * wide;
    return g;
  });
  return { group: group(slices), slices };
}

/** One link of a chain. */
export function link(inks = INKS.yellow) {
  const [r, half] = [0.36, 0.34];
  const points = Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    return [Math.cos(a) * r + Math.sign(Math.cos(a)) * half * Math.min(1, Math.abs(Math.cos(a)) * 6), Math.sin(a) * r, 0];
  });
  return hoop(points, 0.125, inks);
}
export const LINK = 1.12;

export function ice() {
  const clear = paint(INKS.sky, { opacity: 0.5, edge: 0.1 });
  const block = plate(2.0, 1.7, 0.3, 1.3, clear, 0.08);
  block.renderOrder = 4;
  const shine = [[-0.62, 0.36, 0.42], [-0.44, 0.22, 0.2]].map(([x, y, l]) => {
    const m = solid(() => new CapsuleGeometry(0.05, l, 6, 12), INKS.white);
    m.position.set(x, y, 0.68);
    m.rotation.z = -0.75;
    m.renderOrder = 5;
    return m;
  });
  return group(block, shine);
}

export function pennant() {
  const cloth = new PlaneGeometry(1, 0.62, 18, 4);
  const mesh = solid(cloth, INKS.orange, { twoSided: true, edge: 0.3 });
  const home = cloth.attributes.position.array.slice();
  const pole = solid(() => new CapsuleGeometry(0.05, 1.9, 6, 14), INKS.grey);
  const g = group(at(pole, 0, 0.98, 0), at(mesh, 0.53, 1.6, 0), at(solid(() => new SphereGeometry(0.1, 20, 14), INKS.yellow), 0, 2.02, 0));
  g.wave = (t, open = 1) => {
    const p = cloth.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      const x = home[i * 3] + 0.5;
      const y = home[i * 3 + 1];
      p.setXYZ(i, -0.5 + x * mix(0.25, 1, open), y * (1 - x * 0.45) - x * (1 - open) * 0.6, Math.sin(x * 6 - t * 7) * 0.13 * x);
    }
    p.needsUpdate = true;
    cloth.computeVertexNormals();
  };
  return g;
}

export function gift() {
  const [w, h] = [2.0, 1.45];
  const base = group(at(plate(w, h, 0.1, w * 0.86, INKS.purple, 0.05), 0, h / 2, 0), at(plate(0.36, h - 0.04, 0.02, w * 0.88, INKS.yellow, 0.01), 0, h / 2, 0));
  const lid = group(at(plate(w + 0.2, 0.42, 0.09, w * 0.86 + 0.2, INKS.purple, 0.05), 0, 0.21, 0), at(plate(0.38, 0.43, 0.02, w * 0.86 + 0.23, INKS.yellow, 0.01), 0, 0.21, 0));
  for (const s of [-1, 1]) {
    const loop = solid(() => new TorusGeometry(0.27, 0.085, 14, 40), INKS.yellow);
    loop.scale.set(1.25, 0.8, 1.2);
    loop.position.set(s * 0.33, 0.6, 0);
    loop.rotation.z = s * 0.45;
    lid.add(loop);
  }
  lid.add(at(solid(() => new SphereGeometry(0.15, 24, 16), INKS.yellow), 0, 0.5, 0.02));
  lid.position.y = h;
  const g = group(base, lid);
  g.lid = lid;
  g.tall = h;
  g.reach = 4.6;
  return g;
}

export function trophy() {
  const cup = lathe([[0, 0.55], [0.1, 0.56], [0.2, 0.62], [0.36, 0.8], [0.44, 1.05], [0.46, 1.3], [0.42, 1.3], [0.4, 1.08], [0, 0.86]], INKS.yellow, 64);
  const stem = lathe([[0, 0.24], [0.2, 0.24], [0.13, 0.32], [0.08, 0.42], [0.1, 0.58], [0, 0.6]], INKS.yellow, 48);
  const foot = plate(0.62, 0.26, 0.05, 0.5, INKS.ink, 0.03);
  const ears = [-1, 1].map((s) => {
    const e = solid(() => new TorusGeometry(0.2, 0.052, 12, 40), INKS.yellow);
    e.position.set(s * 0.5, 1.03, 0);
    e.scale.y = 1.15;
    return e;
  });
  const star = new Shape(Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? 0.075 : 0.17; return new Vector2(Math.cos(a) * r, Math.sin(a) * r); }));
  const mark = solid(() => new ExtrudeGeometry(star, { depth: 0.05, bevelEnabled: false }), INKS.white);
  return group(cup, stem, at(foot, 0, 0.13, 0), ears, at(mark, 0, 1.05, 0.42));
}

export function laptop(glass = INKS.orange) {
  const lid = group(plate(2.5, 1.62, 0.12, 0.09, INKS.ink, 0.02), at(plate(2.32, 1.44, 0.06, 0.02, glass, 0.004), 0, 0, 0.05));
  return group(at(lid, 0, 0.88, -0.1), at(plate(2.9, 0.13, 0.06, 0.7, INKS.grey, 0.02), 0, 0.03, 0.2));
}
