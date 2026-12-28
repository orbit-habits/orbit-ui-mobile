// The gallery: each act on dummy anchors, drawn at its still second with the same core as the apps. Dev only, never shipped.
import { actOf, loadHabits, Renderer, Stage, HABIT_FILES } from "../src/index.js";

const THINGS = ["shoe", "clock", "bottle", "book", "glass", "plant"];
const SCENES = [
  ["perch", { act: "perch", options: { target: "title", looks: [["desk", 0.5, 0.5]] } }],
  ["guide", { act: "guide", options: { name: "plant" } }],
  ["prize", { act: "prize", options: { name: "shoe" } }],
  ["onTitle", { act: "onTitle", options: { looks: [] } }],
  ["walk", { act: "walk", options: { target: "cell" } }],
  ["dial", { act: "dial", options: { props: ["shoe", "clock", "bottle", null, "book"] } }],
  ["center", { act: "center", options: {} }],
  ["home", { act: "home", options: {} }],
  ["things", { act: "things", options: { target: "cell", names: ["glass", "book", "plant", "clock"] } }],
  ["system", { act: "system", options: {} }],
  ["hello", { act: "hello", options: {} }],
  ["line", { act: "line", options: {} }],
  ["lift", { act: "lift", options: {} }],
  ["beside", { act: "beside", options: { name: "glass" } }],
  ["alarm", { act: "alarm", options: {} }],
  ["mail", { act: "mail", options: {} }],
  ["present", { act: "present", options: {} }],
  ["cup", { act: "cup", options: {} }],
  ["frost", { act: "frost", options: {} }],
  ["chain", { act: "chain", options: {} }],
  ["nap", { act: "nap", options: {} }],
  ["sorry", { act: "sorry", options: {} }],
  ["busy", { act: "busy", options: {} }],
  ["tumble", { act: "tumble", options: {} }],
  ["search", { act: "search", options: {} }],
  ["split", { act: "split", options: {} }],
  ["flag", { act: "flag", options: { target: "cell" } }],
  ["stairs", { act: "stairs", options: { target: "step" } }],
  ["done", { act: "done", options: {} }],
  ["tiles", { act: "tiles", options: { target: "cell", names: ["shoe", "house", "clock", "plant"] } }],
  ["device", { act: "device", options: { what: "laptop" } }],
  ["goalFlag", { act: "goalFlag", options: {} }],
  ["thing", { act: "thing", options: { target: "hub", name: "clock" } }],
];
const MODES = new URLSearchParams(location.search).get("mode") ?? "dark";
const W = 390;
const H = 720;
const only = new URLSearchParams(location.search).get("only");
const T = Number(new URLSearchParams(location.search).get("t") ?? 2.4);

const dummy = (screen) => {
  const at = (name, left, top, width, height) => {
    const e = document.createElement("div");
    Object.assign(e.style, { position: "absolute", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, border: "1px dashed #7777", boxSizing: "border-box" });
    e.dataset.scene = name;
    screen.append(e);
  };
  at("title", 26, 70, 250, 40);
  at("sky", 0, 130, W, 330);
  at("hub", 175, 270, 40, 40);
  [0, 1, 2, 3, 4].forEach((k) => at("moon", 300, 120 + k * 78, 60, 60));
  at("desk", 0, 480, W, 190);
  [0, 1, 2, 3].forEach((k) => at("cell", 26 + k * 84, 500, 74, 60));
  [0, 1, 2, 3].forEach((k) => at("lane", 26 + k * 84, 600, 74, 8));
  [0, 1, 2, 3, 4].forEach((k) => at("step", 26 + k * 66, 560 - k * 14, 56, 16));
  at("plus", 173, 660, 44, 44);
};

const bytesOf = async (name) => new Uint8Array(await new Response((await fetch(`/things/${name}.bin`)).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
const gl = document.createElement("canvas");
gl.width = W * 2;
gl.height = H * 2;
const context = gl.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true });
const renderer = new Renderer(context);
const times = [];
for (const [name, spec] of SCENES) {
  if (only && only !== name) continue;
  const screen = document.createElement("section");
  screen.className = "screen";
  screen.dataset.act = name;
  Object.assign(screen.style, { position: "relative", width: `${W}px`, height: `${H}px`, background: MODES === "light" ? "#FAFAFA" : MODES === "orange" ? "#C4530F" : "#09090B" });
  const label = document.createElement("b");
  label.textContent = name;
  Object.assign(label.style, { position: "absolute", left: "8px", top: "4px", font: "11px sans-serif", color: "#888" });
  const out = document.createElement("canvas");
  out.width = W * 2;
  out.height = H * 2;
  Object.assign(out.style, { position: "absolute", inset: 0, width: `${W}px`, height: `${H}px` });
  screen.append(label);
  dummy(screen);
  screen.append(out);
  document.body.append(screen);
  const box = screen.getBoundingClientRect();
  const adapter = {
    size: () => ({ width: W, height: H }),
    measure: (n, i = 0) => {
      const e = screen.querySelectorAll(`[data-scene="${n}"]`)[i];
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height };
    },
  };
  const stage = new Stage({ adapter, act: actOf(spec), mode: MODES, still: T });
  const began = performance.now();
  await stage.build(renderer, bytesOf);
  stage.frame(T, { exact: true });
  const built = performance.now();
  stage.render(renderer, W * 2, H * 2);
  const ctx = out.getContext("2d");
  ctx.drawImage(gl, 0, gl.height - H * 2, W * 2, H * 2, 0, 0, W * 2, H * 2);
  times.push([name, Math.round(built - began), Math.round(performance.now() - built)]);
}
document.body.dataset.done = "1";
window.__times = times;
