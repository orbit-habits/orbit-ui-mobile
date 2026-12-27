// Motion as pure functions of time. Nothing keeps a state, so any frame draws alone and in any order.
import { clamp, ease, mix, ring, span, spring } from "../../../../../packages/scene/src/motion.js";

export { clamp, ease, mix, ring, span, spring };
export const mix3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k));

/** keys: [[time, value, ease]]. The ease belongs to the part that ends at its key. A value is a number or an array. */
export function track(keys) {
  const blend = Array.isArray(keys[0][1]) ? mix3 : mix;
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i += 1) {
      if (t > keys[i][0]) continue;
      const [from, a] = keys[i - 1];
      const [to, b, curve = ease.soft] = keys[i];
      return blend(a, b, curve((t - from) / (to - from)));
    }
    return keys.at(-1)[1];
  };
}
