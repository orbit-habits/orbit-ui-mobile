// One phone, or one window of the web. It draws a screen, runs its scene and, when it is in play, follows each press.
import { Act } from "./acts.js";
import { at, L, page, t } from "./say.js";
import { SCREENS } from "./screens.js";
import { FACE_ART } from "./face.js";
import { covered, turnDial, turnKids } from "./ui.js";

export const byId = new Map(SCREENS.map((s) => [s.id, s]));
export const all = new Set();
export const talk = new EventTarget();
const near = new IntersectionObserver((list) => {
  for (const e of list) { const p = e.target.phone; p.near = e.isIntersecting; if (p.near && !p.drawn) queue.add(p); else if (!p.near) { queue.delete(p); if (p.drawn) p.rest(); } }
  if (queue.size && !busy) { busy = true; requestAnimationFrame(serve); }
}, { rootMargin: "1100px 200px" });
// A scroll brings a full row of phones at once. Each picture of the page draws one phone, so the scroll stays smooth.
const queue = new Set();
let busy = false;
function serve() {
  const mid = innerHeight / 2;
  const far = (p) => Math.abs(p.box.getBoundingClientRect().top + p.box.clientHeight / 2 - mid);
  const next = [...queue].map((p) => [far(p), p]).sort((a, b) => a[0] - b[0])[0]?.[1];
  if (next) { queue.delete(next); if (next.near && !next.drawn && next.box.isConnected) next.draw(); }
  busy = queue.size > 0;
  if (busy) requestAnimationFrame(serve);
}
if (!document.getElementById("face")) document.body.insertAdjacentHTML("afterbegin", FACE_ART);
const slow = matchMedia("(prefers-reduced-motion: reduce)");

export class Phone {
  /** play: the presses work. Without it the phone only shows its screen. */
  constructor(box, id, { play = false, density = 2 } = {}) {
    Object.assign(this, { box, id, play, density, way: [] });
    box.phone = this;
    box.classList.add("device");
    all.add(this);
    this.size();
    if (play) { box.addEventListener("click", (e) => this.press(e)); box.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("a[role=button]")) { e.preventDefault(); e.target.click(); } }); this.draw(); } else near.observe(box);
  }
  get def() { return byId.get(this.id); }
  size() {
    const wide = Boolean(this.def.wide);
    this.box.classList.toggle("window", wide);
    this.box.style.setProperty("--w", wide ? 1280 : 390);
    this.box.style.setProperty("--h", wide ? 800 : 844);
  }

  draw(way = "") {
    const def = this.def;
    clearTimeout(this.later);
    this.act?.leave();
    this.act = null;
    this.drawn = true;
    this.size();
    const paper = def.paper ?? page.mode;
    const old = this.screen;
    const s = document.createElement("div");
    this.screen = s;
    s.className = `screen ${paper}${def.wide ? " wide" : ""}${way ? ` ${way}` : ""}`;
    s.dataset.w = def.wide ? 1280 : 390;
    s.dataset.id = this.id;
    s.innerHTML = def.html();
    if (!this.play) s.inert = true;
    this.box.append(s);
    if (old) { old.classList.add("gone"); if (way) setTimeout(() => old.remove(), 380); else old.remove(); }
    const line = s.querySelector(":scope>.say");
    const word = line?.querySelector(".on");
    if (word && line.scrollHeight > line.clientHeight + 2) {
      // The first line in view is a full line, so no line is cut.
      const [row, air] = ["lineHeight", "paddingTop"].map((k) => parseFloat(getComputedStyle(line)[k]));
      const end = line.scrollHeight - line.clientHeight;
      const top = air + Math.ceil(Math.max(0, end - air) / row) * row;
      const more = top - end;
      if (more > 0) line.style.paddingBottom = `${more}px`;
      line.scrollTop = top;
    }
    if (def.scroll) s.querySelector(".scroll").scrollTop = def.scroll;
    if (def.act) {
      const canvas = document.createElement("canvas");
      canvas.className = "act";
      canvas.setAttribute("aria-hidden", "true");
      s.append(canvas);
      this.act = new Act(canvas, s, { act: def.act, world: def.flip ? (paper === "light" ? "dark" : "light") : s.querySelector(".sheet") && paper === "orange" ? "dark" : paper, still: def.still ?? 2.6, density: this.density });
      this.act.play = this.play;
      if (this.play) this.touchOrbit(s);
    }
    if (this.play) { this.spin(s.querySelector("[data-dial]")); this.slide(s.querySelector(".ruler")); }
    s.querySelector(".scroll")?.addEventListener("scroll", () => { if (this.act) this.act.fresh = true; }, { passive: true });
    if (this.play && def.auto) this.later = setTimeout(() => this.go(def.auto[0]), def.auto[1]);
  }

  /** Orbit is a control: a tap on it opens the conversation. */
  touchOrbit(s) {
    if (/^(wide-)?chat/.test(this.id) || s.querySelector(".sheet")) return;
    const hit = document.createElement("button");
    hit.type = "button";
    hit.className = "touch";
    hit.dataset.go = "chat";
    hit.setAttribute("aria-label", t("shell.conversationEntry.open"));
    s.append(hit);
    const follow = () => {
      if (!s.isConnected) return;
      const a = this.act;
      if (a?.where) {
        const { at, size, seat } = a.where;
        const left = 40 * (at[0] + a.w / 2);
        const top = 40 * (a.h / 2 - at[1] - (seat ? size : 0));
        hit.style.transform = "translate(" + left + "px," + top + "px)";
        hit.style.setProperty("--r", `${Math.max(46, size * 84)}px`);
      }
      setTimeout(follow, 180);
    };
    follow();
  }

  /** The day turns with a drag, a wheel, or a tap on a habit. The ring follows the finger one to one, goes on with its speed and stops on the nearest habit. */
  spin(dial) {
    if (!dial) return;
    const STEP = 46;
    const TAP = 8;
    const last = () => dial.querySelectorAll(".moon").length - 1;
    const inside = (spot) => Math.max(0, Math.min(last(), spot));
    let hold = null;
    let spot = 0;
    let idle = 0;
    dial.addEventListener("pointerdown", (e) => { hold = { y: e.clientY, from: Number(dial.dataset.front), at: e.clientY, time: e.timeStamp, speed: 0 }; dial.moved = false; });
    dial.addEventListener("pointermove", (e) => {
      if (!hold) return;
      const way = (hold.y - e.clientY) / this.zoom();
      if (!dial.moved) { if (Math.abs(way) < TAP) return; dial.moved = true; dial.setPointerCapture(e.pointerId); }
      const passed = Math.max(1, e.timeStamp - hold.time);
      hold = { ...hold, at: e.clientY, time: e.timeStamp, speed: (hold.at - e.clientY) / this.zoom() / passed };
      spot = inside(hold.from + way / STEP);
      turnDial(dial, spot, true);
    });
    for (const end of ["pointerup", "pointercancel"]) dial.addEventListener(end, (e) => {
      if (hold && dial.moved) turnDial(dial, Math.round(inside(spot + (e.timeStamp - hold.time < 60 ? hold.speed * 160 : 0) / STEP)));
      hold = null;
    });
    dial.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (!idle) spot = Number(dial.dataset.front);
      clearTimeout(idle);
      spot = inside(spot + Math.max(-1, Math.min(1, e.deltaY / STEP)));
      turnDial(dial, spot, true);
      idle = setTimeout(() => { idle = 0; turnDial(dial, Math.round(spot)); }, 140);
    }, { passive: false });
  }
  /** How large the page draws this phone. */
  zoom() { return this.screen.getBoundingClientRect().width / this.screen.offsetWidth; }

  go(id, way = "in") {
    if (id === "-") { id = this.way.pop() ?? "today"; way = "out"; } else if (byId.has(id)) {
      // A window opens the wide form of a screen when there is one.
      if (this.def.wide && byId.has(`wide-${id}`)) id = `wide-${id}`;
      if (id === this.id) return;
      this.way.push(this.id);
      if (this.way.length > 40) this.way.shift();
    } else { console.error(`no screen: ${id}`); return; }
    const next = byId.get(id).html();
    // A sheet and the desk come up by themselves, and the paper behind them stays.
    const flat = this.screen.querySelector(".sheet") || next.includes('class="sheet') || (this.screen.querySelector(".desk") && next.includes('class="desk')) || slow.matches;
    this.id = id;
    this.draw(flat ? "" : way);
    talk.dispatchEvent(new CustomEvent("go", { detail: this }));
  }

  press(event) {
    const hit = event.target.closest("[data-check],[data-log],[data-switch],[data-turn],[data-front-of],[data-mode],[data-go],[data-add],.views button,.words button,.week button,.stepper .ib");
    if (!hit || !this.screen.contains(hit)) return;
    // A drag that starts on a button turns the wheel, and the button stays as it is.
    if (hit.closest("[data-dial]")?.moved) return;
    if (hit.dataset.mode !== undefined) { talk.dispatchEvent(new CustomEvent("mode")); return; }
    if (hit.dataset.switch !== undefined) {
      const on = hit.getAttribute("aria-checked") !== "true";
      hit.setAttribute("aria-checked", on);
      hit.querySelector(".switch").classList.toggle("on", on);
      return;
    }
    if (hit.dataset.turn) { const list = JSON.parse(hit.dataset.turn); hit.textContent = list[(list.indexOf(hit.textContent) + 1) % list.length]; if (this.act) this.act.fresh = true; return; }
    if (hit.dataset.frontOf) { const dial = hit.closest("[data-dial]"); if (hit.dataset.frontOf !== dial.dataset.front) { turnDial(dial, Number(hit.dataset.frontOf)); return; } if (hit.dataset.kids !== undefined) { turnKids(dial, Number(hit.dataset.frontOf)); return; } }
    if (hit.dataset.check !== undefined) { this.check(hit); return; }
    if (hit.dataset.log !== undefined) {
      const on = hit.classList.toggle("is");
      hit.querySelector("span").textContent = on ? L("Registrado", "Logged") : t("habits.logHabit");
      if (on) this.act?.cheer();
      return;
    }
    if (hit.dataset.go) { this.go(hit.dataset.go); return; }
    if (hit.dataset.add !== undefined) { if (hit.classList.toggle("on")) this.act?.cheer(); return; }
    if (hit.matches(".views button")) { hit.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b === hit)); return; }
    if (hit.matches(".words button")) {
      hit.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === hit));
      const name = hit.textContent.trim();
      const says = hit.dataset.say ? JSON.parse(hit.dataset.say) : name.charAt(0).toLowerCase() + name.slice(1);
      // An answer such as "weeks" changes the words of the number next to it.
      const many = this.screen.querySelector(".stepper");
      if (Array.isArray(says) && many) { many.dataset.say = JSON.stringify(says); this.count(many, Number(many.querySelector("strong").textContent)); } else this.speak(says, hit.dataset.none !== undefined);
      return;
    }
    if (hit.matches(".stepper .ib")) {
      const many = hit.closest(".stepper");
      this.count(many, Math.max(1, Number(many.querySelector("strong").textContent) + (hit.matches(":first-child") ? -1 : 1)));
      return;
    }
    hit.classList.toggle("on");
    if (hit.matches(".week button")) {
      const names = [...hit.parentElement.querySelectorAll(".on")].map((b) => (page.lang === "en" ? b.ariaLabel : b.ariaLabel.toLowerCase().replace("-feira", "")));
      // A habit has one day or more.
      if (!names.length) { hit.classList.add("on"); return; }
      const every = L(/^(sábado|domingo)/.test(names[0]) ? "todo" : "toda", "every");
      const last = names.pop();
      this.speak(names.length === 6 ? L("todo dia", "every day") : `${every} ${names.length ? `${names.join(", ")} ${L("e", "and")} ` : ""}${last}`);
    }
  }

  /** The number of the desk, with its words here and in the sentence. */
  count(box, n) {
    const [says, unit] = [JSON.parse(box.dataset.say), JSON.parse(box.dataset.unit)];
    box.querySelector("strong").textContent = n;
    if (unit.length) box.querySelector(".lead").textContent = unit[n === 1 ? 0 : 1];
    if (says.length) this.speak(says[n === 1 ? 0 : 1].replace("{n}", n));
  }
  /** The word in change follows the desk. `none` takes its piece out, and the sentence stays complete. */
  speak(text, none = false) {
    const word = this.screen.querySelector(".say .on");
    if (!word) return;
    word.closest(".bit")?.classList.toggle("off", none);
    if (none) return;
    word.textContent = text;
    if (this.act) this.act.fresh = true;
  }

  /** The hour follows the finger along the day. */
  slide(line) {
    if (!line) return;
    let held = false;
    const move = (e) => {
      const r = line.getBoundingClientRect();
      const half = Math.max(0, Math.min(47, Math.round(((e.clientX - r.left) / r.width) * 48)));
      const text = at(`${String(half >> 1).padStart(2, "0")}:${half % 2 ? "30" : "00"}`);
      const part = (half / 48) * 100;
      line.querySelector(".now").style.left = `${part}%`;
      const hour = line.querySelector(".hour");
      hour.style.left = `${part}%`; hour.textContent = text;
      line.querySelectorAll(".marks span").forEach((m) => { m.style.opacity = Math.abs(parseFloat(m.style.left) - part) < (covered() / 24) * 100 ? 0 : 1; });
      this.speak(text);
    };
    line.addEventListener("pointerdown", (e) => { held = true; line.setPointerCapture(e.pointerId); move(e); });
    line.addEventListener("pointermove", (e) => { if (held) move(e); });
    for (const end of ["pointerup", "pointercancel"]) line.addEventListener(end, () => { held = false; });
  }

  /** One habit is done. */
  check(hit) {
    const on = !hit.classList.contains("on");
    hit.classList.toggle("on", on);
    hit.setAttribute("aria-pressed", on);
    const row = hit.closest("[data-row]");
    row?.classList.toggle("done", on);
    if (on) this.act?.cheer();
    const dial = hit.closest("[data-dial]");
    if (!dial) return;
    const s = this.screen;
    const count = s.querySelector("[data-count]");
    const list = [...dial.querySelectorAll(".moon")];
    const child = (m) => m?.classList.contains("child");
    const ready = (m) => m.classList.contains("done");
    if (count) count.textContent = list.filter((m) => ready(m) && !child(m)).length;
    // A sub-habit counts for its habit, and the next one comes to the front. After the last one, the habit comes back.
    const place = list.indexOf(row);
    let [first, end] = [place, place];
    if (child(row)) {
      while (child(list[first - 1])) first -= 1;
      while (child(list[end + 1])) end += 1;
      const kids = list.slice(first, end + 1);
      const home = list[first - 1];
      home.querySelectorAll(".parts i").forEach((dot, n) => dot.classList.toggle("on", n < kids.filter(ready).length));
      home.querySelector("small span").textContent = t("habits.rowProgress", { done: kids.filter(ready).length, total: kids.length });
    }
    if (!on) return;
    // The next open habit comes to the front. The last one completes the day.
    setTimeout(() => {
      if (this.screen !== s) return;
      const open = (n) => !ready(list[n]);
      const next = child(row)
        ? Array.from({ length: end - first + 1 }, (_, n) => first + ((place - first + n + 1) % (end - first + 1))).find(open) ?? first - 1
        : [...list.keys()].map((n) => (n + place + 1) % list.length).find((n) => open(n) && !(child(list[n]) && ready(list.slice(0, n).findLast((m) => !child(m)))));
      if (next !== undefined) turnDial(dial, next);
      else if (this.def.live === "day") setTimeout(() => this.screen === s && this.go(this.def.wide ? "wide-done" : "today-done"), 500);
    }, 620);
  }

  /** A phone that is far from the window keeps its place and gives back its memory. */
  rest() { this.act?.leave(); this.act = null; this.screen = null; this.drawn = false; this.box.replaceChildren(); }
  leave() { clearTimeout(this.later); this.act?.leave(); near.unobserve(this.box); all.delete(this); this.box.replaceChildren(); this.act = null; this.box.phone = null; }
}
/** Draws each phone again, for a new language or a new theme. */
export const again = () => all.forEach((p) => {
  if (!p.drawn) return;
  if (p.play || p.near) p.draw();
  else p.rest();
});
