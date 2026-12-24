// The inks of the drawings. An ink is a program of the renderer with its values.
const parsed = new Map();
/** "#ED773E" as three numbers from 0 to 1. */
export function rgb(hex) {
  if (!parsed.has(hex)) parsed.set(hex, [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255));
  return parsed.get(hex);
}

/** colours: [tone, shade]. edge: where the darker tone starts, from -1 to 1. An ink with an opacity lets the page through. */
export const paint = ([tone, shade], { edge = 0.16, opacity = 1, twoSided = false } = {}) => ({
  program: "paint",
  tone: rgb(tone),
  shade: rgb(shade),
  edge,
  opacity,
  twoSided,
  clear: opacity < 1,
});

/** One colour with no shade. */
export const flat = (tone, { twoSided = false } = {}) => ({ program: "flat", tone: rgb(tone), twoSided, clear: false });

/** The colours of the drawings, each one with its shade. */
export const INKS = {
  white: ["#F1F2F6", "#C7C9D3"],
  cream: ["#F4F4F6", "#C9C9CC"],
  grey: ["#B4B5BC", "#8F8F93"],
  ink: ["#34343B", "#1A1A1D"],
  orange: ["#ED773E", "#C4530F"],
  yellow: ["#F7BE45", "#DB952B"],
  blue: ["#5C8DF0", "#3C66C6"],
  sky: ["#B5DAF8", "#85B9E8"],
  green: ["#5CBB80", "#378D5C"],
  purple: ["#9076E4", "#6C51C2"],
  clay: ["#E59466", "#C26E40"],
};
/** The worlds of a screen, and Orbit in each one. `shadow` is the strength of the soft shadow on the ground. */
export const DARK = { name: "dark", body: ["#F4F4F6", "#CFCFD4"], eyes: "#09090B", moon: INKS.orange, shadow: 0 };
export const LIGHT = { name: "light", body: ["#2B2B31", "#131316"], eyes: "#FAFAFA", moon: INKS.orange, shadow: 0.36 };
export const ORANGE = { name: "orange", body: ["#FFFFFF", "#F6D5C3"], eyes: "#33150A", moon: ["#33150A", "#1F0B04"], shadow: 0 };
export const WORLDS = { dark: DARK, light: LIGHT, orange: ORANGE };

/** The world of a mode. `flip` is the paper opposite to the one of the screen: an orange screen flips to the dark paper. */
export const worldOf = (mode, paper = "dark") => WORLDS[mode === "flip" ? (paper === "light" ? "dark" : paper === "dark" ? "light" : "dark") : mode] ?? DARK;
