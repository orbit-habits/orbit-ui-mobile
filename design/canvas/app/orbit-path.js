// The path of the habits round Orbit. The page and bake.mjs read the same numbers, so the fall starts where the orbit stops.
export const SLOTS = [{ prop: "shoe", slot: 0 }, { prop: "clock", slot: 1 }, { prop: "bottle", slot: 2 }, { prop: "book", slot: 4 }, { prop: "glass", slot: 5 }, { prop: "plant", slot: 6 }];
export const SIZE = { shoe: 1, clock: 1, bottle: 0.95, book: 1, glass: 1, plant: 1.1 };
export const THING = 1.5;
export const TURN = 6;
export const LOOP = 18;
export const DROP = 5;
export const FLOOR = -3.1;
export const WALLS = { wide: 6.6, tall: 3.75 };

/** Where the habit i is at the time t: in front at the bottom, behind at the top. */
export function pathAt(i, t, { rx = 3.15, ry = 1.95, rz = 2.6, slope = 0.2, turn = TURN, phase = 0 } = {}) {
  const { slot } = SLOTS[i];
  const a = Math.PI / 2 - Math.PI * 2 * (t / turn - slot / 8 + phase);
  const [x, depth] = [Math.cos(a) * rx, Math.sin(a)];
  return { at: [x, -depth * ry + x * slope, depth * rz], depth, yaw: -0.5 * Math.cos(a) - 0.15, roll: 0.1 * Math.sin(t * ((Math.PI * 2 * 6) / LOOP) + slot * 1.3), angle: a };
}
