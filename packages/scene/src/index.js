// @orbit/scene: the 3D scene of the app. Orbit and the habit objects stand on the real elements of a screen.
export { Renderer } from "./renderer.js";
export { Stage, UNIT, TOUCH } from "./stage.js";
export { Player } from "./player.js";
export { Box } from "./box.js";
export { Pace } from "./pace.js";
export { StandIn } from "./stand-in.js";
export { acts } from "./acts.js";
export { actOf } from "./resolve.js";
export { loadHabits } from "./habits.js";
export { DARK, LIGHT, ORANGE, WORLDS, worldOf } from "./paint.js";
export { SLOTS, NAMES, SIZE } from "./orbit-path.js";
import { acts } from "./acts.js";

export const { perch, guide, prize, onTitle, walk, dial, center, home, things, system, hello, line, lift, beside, alarm, mail, present, cup, frost, chain, nap, busy, tumble, search, split, flag, stairs, done, tiles, device, goalFlag, thing, both, frozen } = acts;

/** The names of the drawings that `loadHabits` reads: `things/<name>.bin`. */
export const HABIT_FILES = ["shoe", "clock", "bottle", "book", "glass", "plant"];
