// The six habits. No visitor computes the drawings, and no page loads one that it does not show. There are two files for each habit,
// with the same shape. `things/<name>.bin` is small, for the download of a page: a gzip of a head in JSON and one stream for each kind
// of number. `things/plain/<name>.bin` is ready, for the app of a phone: a head and the numbers as the graphics chip takes them, so
// that a weak phone reads a drawing with almost no work. `npm run plain -w @orbit/scene` writes it from the small file.
import { BufferAttribute, BufferGeometry } from "three";
import { breathe } from "./breathe.js";
import { paint } from "./paint.js";
import { group } from "./solids.js";
import { Solid } from "./renderer.js";

/** The number of steps in one unit of a drawing. */
const GRID = 4096;
/** A triangle can start on one of the last sides that the reader saw. */
const SIDES = 24;
const signed = (v) => (v >>> 1) ^ -(v & 1);

/** Where the bytes of a drawing come from: the host reads one of the two files, and gives the small one back with the gzip removed. */
let source = null;

function split(bytes) {
  const start = 4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, start)));
  let at = start;
  const take = (length) => bytes.subarray(at, (at += length));
  return { head, take };
}
const whole = (bytes) => (bytes.byteOffset % 4 ? bytes.slice() : bytes);

/** The numbers of a plain file, with no copy. Each list starts at a multiple of four. */
function readPlain({ head, take }) {
  const list = (Kind, length) => {
    const { buffer, byteOffset } = take(Math.ceil((length * Kind.BYTES_PER_ELEMENT) / 4) * 4);
    return new Kind(buffer, byteOffset, length);
  };
  return head.parts.map((part) => ({
    part,
    points: list(Int16Array, part.corners * 4),
    normals: list(Int8Array, part.corners * 4),
    index: list(Uint16Array, part.faces * 3),
  }));
}

/**
 * Reads the triangles of a small file. Most of them share a side with a triangle before, so the file holds which side, and how far
 * the third corner is from the place where a flat surface would have it.
 */
async function readSmall({ head, take }) {
  const { parts, codes } = head;
  const corners = parts.reduce((sum, part) => sum + part.corners, 0);
  const [side, low, high] = [take(codes.side), take(codes.corner), take(codes.corner)];
  const [near, far] = [take(corners * 3), take(corners * 3)];
  const turns = [0, 1, 2].map(() => take(corners));
  let [triangle, code, place, turn] = [0, 0, 0, 0];
  const made = [];
  for (const part of parts) {
    const points = new Int16Array(part.corners * 4);
    const normals = new Int8Array(part.corners * 4);
    const index = new Uint16Array(part.faces * 3);
    const sides = new Int32Array(SIDES * 3);
    let fresh = 0;
    let newest = 0;
    // a, b and c are the corners that the guess comes from. A corner with no neighbour starts from the one before it.
    const corner = (a, b, c) => {
      const back = low[code] | (high[code] << 8);
      code += 1;
      if (back) return fresh - back;
      const to = fresh * 4;
      for (let k = 0; k < 3; k += 1, place += 1) {
        const guess = points[a * 4 + k] + points[b * 4 + k] - points[c * 4 + k];
        points[to + k] = guess + signed(near[place] | (far[place] << 8));
        normals[to + k] = ((normals[a * 4 + k] + normals[b * 4 + k]) >> 1) + signed(turns[k][turn]);
      }
      turn += 1;
      fresh += 1;
      return fresh - 1;
    };
    for (let face = 0; face < part.faces; face += 1, triangle += 1) {
      const slot = side[triangle];
      let a;
      let b;
      let c;
      if (slot) {
        const from = ((newest - slot + SIDES * 2) % SIDES) * 3;
        [a, b] = [sides[from], sides[from + 1]];
        c = corner(a, b, sides[from + 2]);
      } else {
        const before = () => Math.max(0, fresh - 1);
        [a, b, c] = [0, 1, 2].map(() => corner(before(), before(), before()));
      }
      index.set([a, b, c], face * 3);
      for (const [from, to, across] of [
        [a, c, b],
        [c, b, a],
        [b, a, c],
      ]) {
        sides.set([from, to, across], newest * 3);
        newest = (newest + 1) % SIDES;
      }
    }
    made.push({ part, points, normals, index });
    await breathe();
  }
  return made;
}

/** The shapes of a drawing, from the bytes of one of its two files. */
export async function shapesOf(bytes) {
  const file = split(whole(bytes));
  return file.head.codes ? readSmall(file) : readPlain(file);
}

async function read(name) {
  return (await shapesOf(await source(name))).map(({ part, points, normals, index }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(points, 4, true));
    geometry.setAttribute("normal", new BufferAttribute(normals, 4, true));
    geometry.setIndex(new BufferAttribute(index, 1));
    return { geometry, ink: paint(part.inks, part), order: part.order ?? 0, swings: part.swings };
  });
}

const files = new Map();
const habits = new Map();
/** Loads the drawings of the habits once. `bytesOf(name)` gives the bytes of one of the two files, with no gzip. */
export const loadHabits = (names, bytesOf) => {
  source ??= bytesOf;
  return Promise.all(
    names.map(async (name) => {
      if (!files.has(name)) files.set(name, read(name));
      habits.set(name, await files.get(name));
    }),
  );
};

/** True when the drawing of a habit is here. */
export const holds = (name) => habits.has(name);

const ARM = 0.32;
/** One habit. `ring(a)` swings the hammer of the clock. */
export function habit(name) {
  const thing = group();
  const arm = group();
  arm.position.y = ARM;
  for (const { geometry, ink, order, swings } of habits.get(name)) {
    const part = new Solid(geometry, ink);
    part.scale.setScalar(32767 / GRID);
    part.renderOrder = order;
    if (swings) part.position.y = -ARM;
    (swings ? arm : thing).add(part);
  }
  thing.add(arm);
  thing.habit = name;
  thing.ring = (a) => {
    arm.rotation.z = a;
  };
  return thing;
}
