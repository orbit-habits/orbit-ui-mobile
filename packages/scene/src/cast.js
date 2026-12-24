// How Orbit moves: blinks, hops and the tour from place to place. Pure functions of time, so any frame draws alone.
import { clamp, ease, mix, ring, span } from "./motion.js";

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

