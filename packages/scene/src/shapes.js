// The points of the simple shapes. The formulas are those of three.js (MIT License, Copyright 2010-2026 three.js authors,
// https://github.com/mrdoob/three.js), and `shapes.test.ts` compares each shape with the same one of three.

/** A list of numbers that the graphics chip reads. A new `version` tells the renderer to send it again. */
export class Numbers {
  constructor(array, itemSize, normalized = false) {
    Object.assign(this, { array, itemSize, normalized, version: 0, count: array.length / itemSize });
  }
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const long = (a) => Math.sqrt(dot(a, a));
const unit = (a) => {
  const l = long(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Points, the way out at each point, and triangles. With no `turns`, the triangles give the way out. */
export class Geometry {
  constructor({ position, normal, index = null }) {
    this.attributes = { position, normal };
    this.index = index;
    if (!normal) this.computeNormals();
  }

  static of(points, turns, faces) {
    return new Geometry({
      position: new Numbers(new Float32Array(points), 3),
      normal: turns && new Numbers(new Float32Array(turns), 3),
      index: faces && new Numbers(new Uint16Array(faces), 1),
    });
  }

  computeNormals() {
    const { position, normal } = this.attributes;
    const { array: at } = position;
    const out = new Float32Array(at.length);
    const corners = this.index?.array ?? at.keys();
    const read = (i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
    let face = [];
    for (const corner of corners) {
      if (corner >= position.count) break;
      face.push(corner);
      if (face.length < 3) continue;
      const [a, b, c] = face.map(read);
      const way = cross(minus(c, b), minus(a, b));
      for (const i of face) for (let k = 0; k < 3; k += 1) out[i * 3 + k] += way[k];
      face = [];
    }
    for (let i = 0; i < out.length; i += 3) out.set(unit([out[i], out[i + 1], out[i + 2]]), i);
    if (normal) {
      normal.array.set(out);
      normal.version += 1;
    } else this.attributes.normal = new Numbers(out, 3);
  }

  /** The lowest and the highest corner of the box that holds all the points: [low, high]. */
  get box() {
    if (this.corners) return this.corners;
    const { array, itemSize, count, normalized } = this.attributes.position;
    const unitOf = normalized ? 32767 : 1;
    const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let i = 0; i < count; i += 1) {
      for (let k = 0; k < 3; k += 1) {
        const v = array[i * itemSize + k] / unitOf;
        low[k] = Math.min(low[k], v);
        high[k] = Math.max(high[k], v);
      }
    }
    this.corners = [low, high];
    return this.corners;
  }

  /** The smallest ball around the middle of the points that holds them all: { center, radius }. */
  get ball() {
    if (this.around) return this.around;
    const { array, itemSize, count, normalized } = this.attributes.position;
    const unitOf = normalized ? 32767 : 1;
    const read = (i, k) => array[i * itemSize + k] / unitOf;
    const [low, high] = this.box;
    const middle = low.map((v, k) => (v + high[k]) / 2);
    let most = 0;
    for (let i = 0; i < count; i += 1) most = Math.max(most, (read(i, 0) - middle[0]) ** 2 + (read(i, 1) - middle[1]) ** 2 + (read(i, 2) - middle[2]) ** 2);
    this.around = { center: { x: middle[0], y: middle[1], z: middle[2] }, radius: Math.sqrt(most) };
    return this.around;
  }
}

/** The triangles of a net of points, row after row. `back` turns their front to the other side. */
export function net(rows, columns, back = false, start = 0) {
  const faces = [];
  for (let r = 0; r < rows; r += 1) {
    for (let k = 0; k < columns; k += 1) {
      const a = start + r * (columns + 1) + k;
      const b = a + columns + 1;
      if (back) faces.push(a, a + 1, b, a + 1, b + 1, b);
      else faces.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return faces;
}

const TURN = Math.PI * 2;

/** A surface from `put(row, column)`, which gives a point and the way out of it. */
function surface(rows, columns, back, put) {
  const [points, turns] = [[], []];
  for (let r = 0; r <= rows; r += 1) {
    for (let k = 0; k <= columns; k += 1) {
      const [point, way] = put(r, k);
      points.push(...point);
      turns.push(...unit(way));
    }
  }
  return Geometry.of(points, turns, net(rows, columns, back));
}

export const sphere = (radius, around, down) =>
  surface(down, around, false, (r, k) => {
    const y = radius * Math.cos((r / down) * Math.PI);
    const ring = Math.sqrt(Math.max(0, radius * radius - y * y));
    const a = (k / around) * TURN;
    const point = [-ring * Math.cos(a), y, ring * Math.sin(a)];
    return [point, point];
  });

/** A tube with a round top and a round bottom. `height` is the straight part. */
export const capsule = (radius, height, cap, around) =>
  surface(cap * 2 + 1, around, true, (r, k) => {
    const top = r > cap;
    const angle = (((top ? r - cap - 1 : r) / cap) * Math.PI) / 2;
    const [ring, up] = top ? [radius * Math.cos(angle), radius * Math.sin(angle)] : [radius * Math.sin(angle), -radius * Math.cos(angle)];
    const a = (k / around) * TURN;
    const [x, z] = [-ring * Math.cos(a), ring * Math.sin(a)];
    return [[x, (top ? height : -height) / 2 + up, z], [x, up, z]];
  });

export const torus = (radius, thick, around, along) =>
  surface(around, along, true, (r, k) => {
    const [v, u] = [(r / around) * TURN, (k / along) * TURN];
    const way = [Math.cos(v) * Math.cos(u), Math.cos(v) * Math.sin(u), Math.sin(v)];
    return [[radius * Math.cos(u) + thick * way[0], radius * Math.sin(u) + thick * way[1], thick * way[2]], way];
  });

/** A flat rectangle that faces the eye. */
export const sheet = (width, height, columns = 1, rows = 1) =>
  surface(rows, columns, false, (r, k) => [[(k / columns - 0.5) * width, (0.5 - r / rows) * height, 0], [0, 0, 1]]);

/** A flat circle that faces the eye. */
export function disc(radius, around) {
  const [points, faces] = [[0, 0, 0], []];
  for (let k = 0; k <= around; k += 1) {
    const a = (k / around) * TURN;
    points.push(radius * Math.cos(a), radius * Math.sin(a), 0);
    if (k) faces.push(k, k + 1, 0);
  }
  return Geometry.of(points, points.map((_, i) => (i % 3 === 2 ? 1 : 0)), faces);
}

/** A round plate that stands on its edge line: a wall and two lids. */
export function drum(radius, height, around) {
  const [points, turns, faces] = [[], [], net(1, around)];
  const ring = (y, way) => {
    for (let k = 0; k <= around; k += 1) {
      const [x, z] = [Math.sin((k / around) * TURN), Math.cos((k / around) * TURN)];
      points.push(radius * x, y, radius * z);
      turns.push(...(way ? [0, way, 0] : [x, 0, z]));
    }
  };
  ring(height / 2);
  ring(-height / 2);
  for (const side of [1, -1]) {
    const middle = points.length / 3;
    points.push(0, (side * height) / 2, 0);
    turns.push(0, side, 0);
    ring((side * height) / 2, side);
    for (let k = 1; k <= around; k += 1) faces.push(middle, middle + (side > 0 ? k : k + 1), middle + (side > 0 ? k + 1 : k));
  }
  return Geometry.of(points, turns, faces);
}

/** A body of revolution: points are [radius, height]. */
export function spun(line, around) {
  const last = line.length - 1;
  const ways = line.slice(0, last).map(([r, y], i) => [line[i + 1][1] - y, r - line[i + 1][0]]);
  const turns = line.map((_, i) => {
    if (i === 0 || i === last) return unit([...ways[Math.min(i, last - 1)], 0]);
    return unit([ways[i][0] + ways[i - 1][0], ways[i][1] + ways[i - 1][1], 0]);
  });
  return surface(around, last, false, (r, k) => {
    const [sin, cos] = [Math.sin((r / around) * TURN), Math.cos((r / around) * TURN)];
    const [[x, y], [out, up]] = [line[k], turns[k]];
    return [[x * sin, y, x * cos], [out * sin, up, out * cos]];
  });
}

/** A soft line through points, as a function of 0 to 1. https://en.wikipedia.org/wiki/Centripetal_Catmull%E2%80%93Rom_spline */
export function softLine(points, closed) {
  const many = points.length;
  const mirror = (a, b) => minus(a, minus(b, a));
  const pick = (i) => {
    if (closed) return points[((i % many) + many) % many];
    if (i < 0) return mirror(points[0], points[1]);
    return i < many ? points[i] : mirror(points[many - 1], points[many - 2]);
  };
  return (t) => {
    const p = (closed ? many : many - 1) * t;
    const first = closed ? Math.floor(p) : Math.min(Math.floor(p), many - 2);
    const w = p - first;
    const [a, b, c, d] = [-1, 0, 1, 2].map((i) => pick(first + i));
    const gap = (from, to) => Math.sqrt(long(minus(from, to)));
    let [before, here, after] = [gap(a, b), gap(b, c), gap(c, d)];
    if (here < 1e-4) here = 1;
    if (before < 1e-4) before = here;
    if (after < 1e-4) after = here;
    return b.map((v, k) => {
      const out = ((v - a[k]) / before - (c[k] - a[k]) / (before + here) + (c[k] - v) / here) * here;
      const into = ((c[k] - v) / here - (d[k] - v) / (here + after) + (d[k] - c[k]) / after) * here;
      return v + out * w + (-3 * v + 3 * c[k] - 2 * out - into) * w * w + (2 * v - 2 * c[k] + out + into) * w * w * w;
    });
  };
}

/** Straight lines from point to point, as a function of 0 to 1. */
export function straightLine(points) {
  const lengths = points.slice(1).map((point, i) => long(minus(point, points[i])));
  const whole = lengths.reduce((sum, one) => sum + one, 0);
  return (t) => {
    let left = t * whole;
    let i = 0;
    while (i < lengths.length - 1 && left > lengths[i]) {
      left -= lengths[i];
      i += 1;
    }
    return points[i].map((v, k) => v + (points[i + 1][k] - v) * (left / lengths[i]));
  };
}

const STEPS = 200;
/** The same line with equal steps along its length. It gives the t of the line. */
function evenSteps(line) {
  const sums = [0];
  let last = line(0);
  for (let i = 1; i <= STEPS; i += 1) {
    const next = line(i / STEPS);
    sums.push(sums[i - 1] + long(minus(next, last)));
    last = next;
  }
  return (u) => {
    const goal = u * sums[STEPS];
    let i = 0;
    while (i < STEPS - 1 && sums[i + 1] <= goal) i += 1;
    return Math.min(1, (i + (goal - sums[i]) / (sums[i + 1] - sums[i])) / STEPS);
  };
}

const turnAround = (v, axis, angle) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [side, part] = [cross(axis, v), dot(axis, v) * (1 - c)];
  return v.map((one, k) => one * c + side[k] * s + axis[k] * part);
};
const angleOf = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b))));

/** The two ways across the line at each step. They turn as little as they can, so the tube has no twist. */
function acrossOf(ways, closed) {
  const least = [2, 1, 0].reduce((best, k) => (Math.abs(ways[0][k]) < Math.abs(ways[0][best]) ? k : best), 2);
  const start = [0, 1, 2].map((k) => (k === least ? 1 : 0));
  const sides = [cross(ways[0], unit(cross(ways[0], start)))];
  for (let i = 1; i < ways.length; i += 1) {
    const axis = cross(ways[i - 1], ways[i]);
    sides.push(long(axis) > Number.EPSILON ? turnAround(sides[i - 1], unit(axis), angleOf(ways[i - 1], ways[i])) : sides[i - 1]);
  }
  if (!closed) return sides;
  const last = sides.length - 1;
  const twist = (angleOf(sides[0], sides[last]) / last) * (dot(ways[0], cross(sides[0], sides[last])) > 0 ? -1 : 1);
  return sides.map((side, i) => (i ? turnAround(side, ways[i], twist * i) : side));
}

/** A round tube along a line. */
export function pipe(line, along, radius, around, closed = false) {
  const even = evenSteps(line);
  const at = Array.from({ length: along + 1 }, (_, i) => even(i / along));
  const ways = at.map((t) => unit(minus(line(Math.min(1, t + 1e-4)), line(Math.max(0, t - 1e-4)))));
  const sides = acrossOf(ways, closed);
  return surface(along, around, false, (r, k) => {
    const i = closed && r === along ? 0 : r;
    const [middle, other] = [line(at[i]), cross(ways[i], sides[i])];
    const [sin, cos] = [Math.sin((k / around) * TURN), -Math.cos((k / around) * TURN)];
    const way = sides[i].map((v, n) => cos * v + sin * other[n]);
    return [middle.map((v, n) => v + radius * way[n]), way];
  });
}

/** The corner points of a rectangle with round corners, in the order of the clock. */
export function roundCorners(width, height, radius, steps) {
  const [w, h, r] = [width / 2, height / 2, Math.min(radius, width / 2, height / 2)];
  const points = [];
  for (const [x, y, quarter] of [[w - r, -h + r, -1], [w - r, h - r, 0], [-w + r, h - r, 1], [-w + r, -h + r, 2]]) {
    for (let i = 0; i <= steps; i += 1) {
      const a = ((quarter + i / steps) * Math.PI) / 2;
      const next = [x + r * Math.cos(a), y + r * Math.sin(a)];
      if (points.every(([px, py]) => Math.hypot(px - next[0], py - next[1]) > 1e-9)) points.push(next);
    }
  }
  return points.reverse();
}

/** Where a corner goes when each side of the outline moves one unit out. */
function outward(point, before, after) {
  const side = (from, to) => {
    const [x, y] = [to[0] - from[0], to[1] - from[1]];
    const l = Math.hypot(x, y);
    return [-y / l, x / l];
  };
  const [a, b] = [side(before, point), side(point, after)];
  const grow = 1 + a[0] * b[0] + a[1] * b[1];
  return [(a[0] + b[0]) / grow, (a[1] + b[1]) / grow];
}

/**
 * A flat outline with a thickness, from `layers`: [z, how far its edge goes out]. The outline follows the clock. Its lids are a fan from the
 * point `middle`, or from the first point of the outline: nothing of the outline stands between that point and the others.
 */
function thick(outline, layers, middle) {
  const many = outline.length;
  const ways = outline.map((point, i) => outward(point, outline[(i + many - 1) % many], outline[(i + 1) % many]));
  const rings = layers.map(([z, grow]) => outline.map(([x, y], i) => [x + ways[i][0] * grow, y + ways[i][1] * grow, z]));
  const points = [];
  const face = (...corners) => { for (const corner of corners) points.push(...corner); };
  const [back, front] = [rings[0], rings[rings.length - 1]];
  const [hub, far] = middle ? [[...middle, back[0][2]], [...middle, front[0][2]]] : [back[0], front[0]];
  for (let i = middle ? 0 : 1; i < (middle ? many : many - 1); i += 1) {
    const k = (i + 1) % many;
    face(hub, back[i], back[k]);
    face(far, front[k], front[i]);
  }
  for (let s = 0; s < rings.length - 1; s += 1) {
    for (let i = 0; i < many; i += 1) {
      const k = (i + many - 1) % many;
      const [a, b, c, d] = [rings[s][i], rings[s][k], rings[s + 1][k], rings[s + 1][i]];
      face(a, b, d, b, c, d);
    }
  }
  return points;
}

/** A plate from an outline, with a soft edge. Its middle is at zero. */
export function softPlate(outline, depth, bevel, steps) {
  const inner = Math.max(0.001, depth - bevel * 2);
  const back = Array.from({ length: steps }, (_, b) => {
    const a = ((b / steps) * Math.PI) / 2;
    return [bevel * Math.cos(a), bevel * (Math.sin(a) - 1)];
  });
  const from = -depth / 2 + bevel;
  const layers = [...back.map(([z, grow]) => [from - z, grow]), [from, 0], [from + inner, 0], ...back.reverse().map(([z, grow]) => [from + inner + z, grow])];
  return Geometry.of(thick(outline, layers));
}

/** A plate from an outline, with sharp edges, from zero to `depth`. */
export const slab = (outline, depth, middle) => Geometry.of(thick(outline, [[0, 0], [depth, 0]], middle));

/** A slice from an outline: it is `depth` wide from left to right. */
export function slice(outline, depth) {
  const points = thick(outline, [[-depth / 2, 0], [depth / 2, 0]]);
  for (let i = 0; i < points.length; i += 3) [points[i], points[i + 2]] = [points[i + 2], -points[i]];
  return Geometry.of(points);
}
