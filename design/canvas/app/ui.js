// The parts of the screens. Each part is a function that returns HTML.
import { at, i, L, page, t } from "./say.js";

const small = () => document.documentElement.classList.contains("small");
const pen = document.createElement("canvas").getContext("2d");
/** The width of a line for each pixel of its size. The page loads the display font before the first screen. */
const share = (line) => { pen.font = '600 100px "Space Grotesk"'; return pen.measureText(line).width / 100 - 0.045 * line.length; };
/** Two short lines. The second one has the accent. A "|" sets the break, or the words fall into two even lines. */
export function two(text, { max = 32, wide = 330, cls = "" } = {}) {
  if (wide < 400 && small()) { wide -= 22; max *= 0.9; }
  let lines = text.split("|");
  if (lines.length === 1 && text.length > 9) {
    const w = text.split(" ");
    if (w.length > 1) { const cuts = w.slice(1).map((_, k) => [w.slice(0, k + 1).join(" "), w.slice(k + 1).join(" ")]); lines = cuts.reduce((a, b) => (Math.max(b[0].length, b[1].length) < Math.max(a[0].length, a[1].length) ? b : a)); }
  }
  const long = Math.max(...lines.map((l) => share(l.replace(/<[^>]*>/g, "").trim())));
  return `<h1 class="big ${cls}" style="font-size:${Math.max(20, Math.min(max, Math.floor(wide / long)))}px">${lines.map((l) => `<span>${l.trim()}</span>`).join("")}</h1>`;
}
export const lead = (text, cls = "") => `<p class="lead ${cls}">${text}</p>`;
export const cap = (text, cls = "") => `<p class="cap ${cls}">${text}</p>`;
export const go = (to) => (to ? ` data-go="${to}"` : "");
export const ib = (icon, label, to = "", cls = "") => `<button type="button" class="ib ${cls}" aria-label="${label}"${go(to)}>${icon}</button>`;
export const btn = (label, { to = "", kind = "", icon = "" } = {}) => `<button type="button" class="btn ${kind}"${go(to)}>${icon}<span>${label}</span></button>`;
/** The next step of a flow: an arrow at the right end of the line, after each other way. */
export const onward = (label, to = "") => `<button type="button" class="btn onward" aria-label="${label}"${go(to)}>${i("arrow-right", 24)}</button>`;
export const link = (label, to = "") => `<button type="button" class="quiet"${go(to)}>${label}</button>`;
export const foot = (...ways) => `<footer class="foot">${ways.join("")}</footer>`;

export const status = () => `<div class="status" aria-hidden="true"><span>9:41</span><span><svg viewBox="0 0 18 12" width="18" height="12"><path fill="currentColor" d="M0 8h3v4H0zM5 5.5h3V12H5zM10 3h3v9h-3zM15 0h3v12h-3z"/></svg><svg viewBox="0 0 26 12" width="26" height="12"><rect x=".6" y=".6" width="21.8" height="10.8" rx="3.2" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.2"/><rect x="2.4" y="2.4" width="15" height="7.2" rx="1.6" fill="currentColor"/><path d="M24 4v4c.9-.3 1.4-1.1 1.4-2S24.900 4.300 24 4z" fill="currentColor" fill-opacity=".5"/></svg></span></div>`;
const bell = (n = 2) => ib(`${i("bell", 20)}${n ? `<b class="count">${n}</b>` : ""}`, t("notifications.title"), "alerts");
/** The top of a tab: its views at the left, its tools at the right. */
export const head = (left = "", ...tools) => `<header class="top"><div style="padding-left:12px">${left}</div><span class="gap"></span>${tools.join("")}${bell()}</header>`;
/** The top of a page that opens from another one. */
export const back = (to = "", right = "", label = t("common.back")) => `<header class="top">${ib(i("arrow-left"), label, to || "-")}<span class="gap"></span>${right}</header>`;
/** The top of a flow: the way back, a point for each step and the way out. */
export const steps = (now, all, { to = "-", out = "today", first = false } = {}) => `<header class="top">${first ? '<span class="ib"></span>' : ib(i("arrow-left"), t("habits.flow.back"), to)}<div class="steps" role="img" aria-label="${t("habits.flow.progress", { position: now, total: all })}">${all > 1 ? Array.from({ length: all }, (_, k) => `<i class="${k < now ? "on" : ""}${k === now - 1 ? " at" : ""}"></i>`).join("") : ""}</div>${out ? ib(i("x"), t("habits.flow.close"), out) : '<span class="ib"></span>'}</header>`;
export const TABS = [["today", "nav.today", "circle-check"], ["calendar", "nav.calendar", "calendar"], ["progress", "nav.progress", "chart-bar"], ["profile", "nav.profile", "user"]];
export const FACE = '<svg class="orb" viewBox="0 0 16 12" aria-hidden="true"><use href="#face"/></svg>';
/** The way round the app: four words. The create button is in their middle, and Orbit waits there when it has no other work. */
export const bar = (on = "") => { const tab = ([id, label, art]) => `<button type="button" class="tab${id === on ? " on" : ""}" data-go="${id}" aria-label="${t(label)}"${id === on ? ' aria-current="page"' : ""}>${i(art, 24)}</button>`; return `<i class="floor"></i><nav class="bar" aria-label="${t("nav.mainNavigation")}">${tab(TABS[0])}${tab(TABS[1])}<button type="button" class="plus" data-go="new-what" aria-label="${t("nav.createHabit")}"><span class="full">${i("plus", 20, 2.6)}</span><i>${i("plus", 11, 3.4)}</i></button>${tab(TABS[2])}${tab(TABS[3])}</nav>`; };
export const sky = (high = 0, cls = "") => `<div class="sky ${cls || (high ? "" : "grow")}"${high ? ` style="height:${high}px"` : ""}></div>`;
export const scroll = (inner, cls = "") => `<div class="scroll ${cls}">${inner}</div>`;
/** One idea: its words, a scene below them, and the ways on. */
export const moment = ({ top = '<div class="s28"></div>', q, line: said = "", body = "", ways = "", max = 38, tab = null, high = 0 }) => `${status()}${top}<div class="ask">${two(q, { max })}${said ? lead(said) : ""}</div>${sky(high)}${body ? `<div class="body">${body}</div>` : ""}<footer class="foot${tab === null ? "" : " tabbed"}">${ways}</footer>${tab === null ? "" : bar(tab)}`;

/** The views of a place, as words. */
export const seg = (list, on, { to = [], cls = "" } = {}) => `<div class="views ${cls}" role="tablist">${list.map((label, k) => `<button type="button" role="tab" aria-selected="${k === on}"${go(to[k])}>${label}</button>`).join("")}</div>`;
/** Answers, as pills. The chosen one is filled. `says`: the words that each answer puts in the sentence. `none`: the place of the answer that takes its piece out of the sentence. */
export const words = (list, on = -1, { to = [], cls = "", none = -1, says = [] } = {}) => `<div class="words ${cls}">${list.map((label, k) => `<button type="button" class="${k === on ? "on" : ""}"${k === none ? " data-none" : ""}${says[k] ? ` data-say='${JSON.stringify(says[k])}'` : ""}${go(Array.isArray(to) ? to[k] : to)}>${label}</button>`).join("")}</div>`;
/** Doors to other questions, as a grid of icons. `on`: the doors that already have an answer. */
export const tiles = (list, { on = [] } = {}) => `<div class="tiles">${list.map(([icon, label, to]) => `<button type="button"${go(to)}><span class="pic">${i(icon, 24, 1.6)}${on.includes(to) ? `<i>${i("check", 16, 2.6)}</i>` : ""}</span><span>${label}</span></button>`).join("")}</div>`;

/** The sentence. A word that a person can change is a button. */
/** A full stop or a comma stays with its word, also when the word breaks in two lines. `many`: a long sentence is smaller on a small phone. */
export const say = (html, cls = "") => `<p class="say ${html.split('role="button"').length > 3 ? "many" : ""} ${cls}">${html.replace(/(<a role="button" tabindex="0" class="on"(?:(?!<\/a>).)*<\/a>)([.,?])/g, '<span class="tie">$1$2</span>')}</p>`;
/** The question of now. It stands below what the person already said, and it is a whole question. */
export const ask = (question) => ` <span class="q">${question}</span>`;
/** A piece of the sentence that an answer can take out. `end`: the full stop that stays when the piece goes. */
export const bit = (html, end = "") => `<span class="bit">${html}</span>${end ? `<span class="end-dot">${end}</span>` : ""}`;
/** A browser keeps a real button in one block, so a word of the sentence is a part that flows with the text. The word in change is one block. */
export const word = (label, { to = "", on = false, add = false, turn = null, mode = "" } = {}) => `<a role="button" tabindex="0" class="${on ? "on" : add ? "add" : ""}"${go(to)}${turn ? ` data-turn='${JSON.stringify(turn)}'` : ""}${mode ? ` data-mode aria-label="${mode}"` : ""}>${label}</a>`;
/** The desk: the opposite paper, with the answers for the word that is on. */
export const desk = (inner, { label = "", ways = "" } = {}) => `<section class="desk flip end">${label ? cap(label) : ""}${inner}${ways ? foot(ways) : ""}</section>`;
export const week = (on) => `<div class="week">${["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d, k) => `<button type="button" class="${on.includes(k) ? "on" : ""}" aria-label="${t(`onboarding.flow.when.daysLong.${d}`)}">${t(`onboarding.flow.when.days.${d}`).slice(0, 3)}</button>`).join("")}</div>`;
/** `says`: the words for one and for many, in the sentence. `unit`: the same, next to the number. */
export const stepper = (n, { unit = [], says = [] } = {}) => `<div class="stepper" data-say='${JSON.stringify(says)}' data-unit='${JSON.stringify(unit)}'>${ib(i("minus"), t("habits.form.repeatLess"))}<strong>${n}</strong>${ib(i("plus"), t("habits.form.repeatMore"))}${unit.length ? `<p class="lead">${unit[n === 1 ? 0 : 1]}</p>` : ""}</div>`;
/** The hours on each side of the chosen one that its label covers. A clock with AM and PM needs more. */
export const covered = () => (page.lang === "en" ? 5.2 : 3.6);
/** The hours of one day in one line. Orbit stands on the chosen one. */
export function ruler(time) {
  const [H, M] = time.split(":").map(Number);
  const now = H + M / 60;
  const part = (k) => `left:${Math.round((k / 24) * 1000) / 10}%`;
  const name = (k) => (page.lang === "en" ? ["12 AM", "6 AM", "12 PM", "6 PM", "12 AM"][k / 6] : `${k}h`);
  const marks = [0, 6, 12, 18, 24].filter((k) => Math.abs(k - now) > covered()).map((k) => `<span style="${part(k)}">${name(k)}</span>`).join("");
  return `<div class="ruler"><span class="ticks">${Array.from({ length: 25 }, (_, k) => `<i class="${k % 6 ? "" : "six"}"></i>`).join("")}</span><span class="marks">${marks}</span><i class="now" style="${part(now)}"></i><b class="hour" style="${part(now)}">${at(time)}</b></div>`;
}
/** A place to write: one line, with no box. */
export const field = (hint, { value = "", icon = "", error = "", on = false, tall = false } = {}) => `<div><div class="type${on ? " on" : ""}${tall ? " tall" : ""}${error ? " bad" : ""}"><span class="${value ? "" : "hint"}">${value || hint}${on ? '<i class="caret"></i>' : ""}</span>${icon}</div>${error ? `<p class="err">${error}</p>` : ""}</div>`;
export const code = (digits = "", bad = false) => `<div class="code${bad ? " bad" : ""}">${Array.from({ length: 6 }, (_, k) => `<span class="${k === digits.length ? "now" : ""}">${digits[k] ?? ""}</span>`).join("")}</div>`;

export const check = (on, name) => `<button type="button" class="check${on ? " on" : ""}" data-check aria-pressed="${Boolean(on)}" aria-label="${name}"><i>${i("check", 15, 3.2)}</i></button>`;
/** One habit of a list. */
/** The first letter of a habit with no emoji, in a quiet circle. */
const letter = (name) => `<span class="letter">${name[0].toUpperCase()}</span>`;
export const row = ({ letters = false, emoji, name, meta = "", done = false, late = false, to = "habit", kids = "", child = false, more = "", pick = null, mark = true, cls = "" }) => `<div class="row${done ? " done" : ""}${child ? " child" : ""} ${cls}" data-row>${pick === null ? "" : `<span class="dot${pick ? " on" : ""}">${i("check", 14, 3.2)}</span>`}<button type="button" class="open"${go(to)}>${emoji || letters ? `<span class="emo">${emoji || letter(name)}</span>` : ""}<span class="txt"><b>${name}</b>${meta || late ? `<small>${late ? `<em>${t("habits.overdue")}</em>${meta ? " · " : ""}` : ""}${meta}</small>` : ""}</span></button>${kids}${more}${mark ? check(done, name) : ""}</div>`;
/** One line of a list of settings. */
export function cell(label, { icon = "", value = "", to = "", on = null, note = "", kind = "", right = "" } = {}) {
  const tail = on === null ? `${value ? `<span class="val">${value}</span>` : ""}${right}` : `<span class="switch${on ? " on" : ""}"><i></i></span>`;
  const tag = tail.includes("<button") || (on === null && !to) ? "div" : "button";
  return `<${tag}${tag === "button" ? ' type="button"' : ""} class="cell ${kind}"${on === null ? go(to) : ` data-switch role="switch" aria-checked="${on}"`}>${icon ? `<span class="ic">${icon}</span>` : ""}<span class="txt"><b>${label}</b>${note ? `<small>${note}</small>` : ""}</span>${tail}</${tag}>`;
}
export const group = (...cells) => `<div class="group">${cells.join("")}</div>`;
export const duo = (...cells) => `<div class="duo">${cells.join("")}</div>`;
export const h = (text) => `<h2 class="h">${text}</h2>`;
export const track = (part) => `<div class="track"><i style="--go:${part}"></i></div>`;
export const facts = (...list) => `<div class="facts">${list.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join("")}</div>`;
export const band = (inner, to = "") => (to ? `<button type="button" class="band"${go(to)}>${inner}</button>` : `<section class="band">${inner}</section>`);
/** The last turns of a repeat in a circle, from the top. 1 is done, 2 is frozen. The last one is the turn of now. `label` says what one turn is. */
export function round30(list, { d = 230, r = 6.5, label } = {}) {
  const R = d / 2 - r - 1;
  const point = (on, k) => {
    const a = ((k + 1) / list.length) * Math.PI * 2 - Math.PI / 2;
    const last = k === list.length - 1;
    return `<circle class="${last ? "last" : on === 2 ? "ice" : on ? "on" : ""}" cx="${Math.round(10 * (d / 2 + R * Math.cos(a))) / 10}" cy="${Math.round(10 * (d / 2 + R * Math.sin(a))) / 10}" r="${last ? r * 1.35 : on ? r : r * 0.55}"/>`;
  };
  return `<div class="round30" style="--d:${d}px" role="img" aria-label="${label}"><svg viewBox="0 0 ${d} ${d}">${list.map(point).join("")}</svg><i class="hub"></i></div>`;
}

// ---------------------------------------------------------------- the day: the habits turn round Orbit
const FAR = 420;
/** The ring of the phone goes past its left side. The window shows the full ring. */
const ringOf = (full) => (full ? { R: 262, x: 372, steps: [104, 66, 54] } : { R: FAR, x: 116 - FAR, steps: small() ? [92, 54, 46] : [96, 66, 54] });
const across = (y, { R, x }) => x + Math.sqrt(R * R - Math.min(y * y, R * R));
/** The sub-habits stand on an inner orbit, this far inside the one of the day. */
const INNER = 40;
/** The place of each habit when the one at `front` is in front. `kids` says which ones are sub-habits, and those stand closer together. */
function places(kids, front, full = false) {
  const ring = ringOf(full);
  const [near, far, close] = ring.steps;
  // On a small phone, open sub-habits leave room for two habits above the one in front.
  const tight = !full && small() && kids.some(Boolean);
  const at = (y) => ({ x: Math.round(across(y, ring) * 10) / 10, y, out: full ? Math.abs(y) > ring.R + 6 : across(y, ring) < 16 || (tight && y < -170) });
  const list = kids.map(() => at(0));
  const walk = (step) => { let y = 0; for (let k = front + step; k >= 0 && k < kids.length; k += step) { y += k === front + step ? near : kids[k] && kids[k - step] ? close : far; list[k] = at(step * y); } };
  walk(1);
  walk(-1);
  return list;
}
/** The day stands in the middle of its place: few habits before the one in front lift the ring, and few after it let the ring down. */
const middle = (list) => {
  const seen = list.filter((p) => !p.out);
  return Math.round(Math.max(-60, Math.min(small() ? 60 : 104, (seen[0].y + seen.at(-1).y) / 2)));
};
/** The height of the place of the day in the drawings of the phone, of the small phone and of the window. */
const tall = (full) => (full ? 636 : small() ? 400 : 562);
/** A habit whose middle is this near the top or the bottom of its place is out of view, so that no habit is cut. */
const MARGIN = 14;
function fit(list, full) {
  const eye = tall(full) * (full ? 0.45 : 0.46) - (full ? 0 : middle(list));
  return list.map((p) => ({ ...p, out: p.out || eye + p.y <= MARGIN || eye + p.y >= tall(full) - MARGIN }));
}
/** The inner orbits: each one leaves its habit and goes through its sub-habits. */
function inner(kids, list, front, full) {
  const { R } = ringOf(full);
  const paths = [];
  for (let k = 1; k < kids.length; k += 1) {
    if (!kids[k] || kids[k - 1]) continue;
    let last = k;
    while (kids[last + 1]) last += 1;
    const seen = list.slice(k, last + 1).filter((p) => !p.out);
    if (!seen.length) continue;
    const [a, z, home] = [seen[0], seen.at(-1), list[k - 1]];
    const from = home.y + (k - 1 === front ? 34 : 18);
    const start = home.out ? `M${a.x + INNER} ${a.y}` : `M${home.x + 6} ${from}C${home.x + 12} ${from + (a.y - from) * 0.5} ${a.x + INNER} ${from + (a.y - from) * 0.3} ${a.x + INNER} ${a.y}`;
    paths.push(`${start}A${R} ${R} 0 0 1 ${z.x + INNER} ${z.y}`);
  }
  return paths.join("");
}
/** `spot` is the place of the wheel, also between two habits. `held` is a finger or a wheel that moves it, so the ring follows with no delay. */
export function turnDial(dial, spot, held = false) {
  const front = Math.round(spot);
  const full = dial.classList.contains("full");
  const moons = [...dial.querySelectorAll(".moon")];
  const kids = moons.map((m) => m.classList.contains("child"));
  const [from, part] = [Math.floor(spot), spot % 1];
  const start = places(kids, from, full);
  const end = part ? places(kids, from + 1, full) : start;
  const ring = ringOf(full);
  const [near, next] = [fit(start, full), fit(end, full)];
  const list = start.map((p, k) => { const y = p.y + (end[k].y - p.y) * part; return { x: across(y, ring), y, out: (part < 0.5 ? near : next)[k].out }; });
  dial.classList.toggle("held", held);
  dial.dataset.front = front;
  dial.until = performance.now() + 700;
  if (!full) dial.style.setProperty("--lift", `${middle(start) + (middle(end) - middle(start)) * part}px`);
  dial.querySelector(".inner").setAttribute("d", inner(kids, list, front, full));
  moons.forEach((m, k) => {
    const p = list[k];
    m.style.setProperty("--x", `${p.x + (kids[k] ? INNER : 0)}px`);
    m.style.setProperty("--y", `${p.y}px`);
    m.classList.toggle("on", k === front);
    m.style.opacity = p.out ? 0 : 1;
    m.style.visibility = p.out ? "hidden" : "";
  });
}
/** The sub-habits of a closed habit, as small points next to its number. */
export const parts = (ready, all) => `<i class="parts">${Array.from({ length: all }, (_, k) => `<i class="${k < ready ? "on" : ""}"></i>`).join("")}</i><span>${t("habits.rowProgress", { done: ready, total: all })}</span>`;
/** One habit on the ring. `kids`: a tap on it, when it is in front, opens and closes its sub-habits. */
function moon(it, k, front, p) {
  const open = it.mark !== false;
  const waits = it.name.startsWith("<");
  const face = it.emoji || (it.step || waits ? "" : letter(it.name));
  const ways = it.step ? `<div class="acts"><button type="button" data-go="today" aria-label="${t("today.setupChecklist.dismiss")}"><span>${i("x", 20)}</span></button></div>` : `<div class="acts"><button type="button" data-go="today-undo" aria-label="${t("habits.actions.skip")}"><span>${i("player-skip-forward", 20)}</span></button><button type="button" data-go="${it.late ? "habit-plan" : "habit-when"}" aria-label="${t("habits.actions.rescheduleAstra")}"><span>${i("calendar-event", 20)}</span></button><button type="button" data-go="row-menu" aria-label="${t("habits.actions.more")}"><span>${i("dots", 20)}</span></button></div>`;
  return `<div class="moon${k === front ? " on" : ""}${it.done ? " done" : ""}${it.child ? " child" : ""}${it.step ? " step" : ""}${waits ? " bare" : ""}" data-row style="--x:${p.x + (it.child ? INNER : 0)}px;--y:${p.y}px${p.out ? ";opacity:0;visibility:hidden" : ""}"><div class="in"><button type="button" class="open" data-front-of="${k}"${it.kids ? ` data-kids aria-expanded="${it.kids === "open"}"` : go(it.to ?? "habit")}><span class="emo"${it.prop ? ` data-prop="${it.prop}"` : ""}><span>${face}</span></span><span class="txt${open ? " ways" : ""}"><b>${it.name}</b>${it.meta ? `<small>${it.meta}</small>` : ""}</span></button>${open ? check(it.done, it.name) + ways : ""}</div></div>`;
}
/** The sub-habits come out of their habit and go back into it. The other habits make room. */
export function turnKids(dial, k) {
  const home = dial.querySelectorAll(".moon")[k];
  const full = dial.classList.contains("full");
  const child = () => (home.nextElementSibling?.classList.contains("child") ? home.nextElementSibling : null);
  const open = !child();
  if (open) {
    const ready = home.querySelectorAll(".parts .on").length;
    const start = places([false], 0, full)[0];
    home.insertAdjacentHTML("afterend", kid().map((name, n) => moon({ emoji: "", name, child: true, done: n < ready }, -1, k, { ...start, out: true })).join(""));
    // The first place of a sub-habit is the one of its habit, so that it moves out from there.
    void dial.offsetHeight;
  } else while (child()) child().remove();
  home.querySelector("[data-kids]").setAttribute("aria-expanded", open);
  dial.querySelectorAll("[data-front-of]").forEach((b, n) => { b.dataset.frontOf = n; });
  turnDial(dial, k);
}
/** list: { emoji, name, meta, prop, done, to, mark, child }. front: the habit in front of Orbit. */
export function dial(list, front, full = false) {
  const ring = ringOf(full);
  const kids = list.map((it) => Boolean(it.child));
  const all = places(kids, front, full);
  const spots = fit(all, full);
  const line = Math.round(ring.R * 0.86);
  const x = Math.round(across(line, ring));
  const way = full ? `<circle cx="${ring.x}" cy="0" r="${ring.R}"/>` : `<path d="M${x} ${-line}A${ring.R} ${ring.R} 0 0 1 ${x} ${line}"/>`;
  return `<div class="dial${full ? " full" : ""}" data-dial data-front="${front}" style="--lift:${full ? 0 : middle(all)}px"><svg class="way" width="1" height="1">${way}<path class="inner" d="${inner(kids, spots, front, full)}"/></svg><i class="hub"></i>${list.map((it, k) => moon(it, k, front, spots[k])).join("")}</div>`;
}

/** A sheet over a screen, on the opposite paper. `under` is the screen behind it. */
export const sheet = (inner, { title = "", under = "", close = true } = {}) => `<div class="under" inert>${under}</div><div class="veil" data-go="-"></div><section class="sheet flip end" role="dialog">${title || close ? `<header><h2>${title}</h2>${close ? ib(i("x"), t("common.close"), "-") : ""}</header>` : ""}${inner}</section>`;
export const toast = (text, action = "") => `<div class="toast"><span>${text}</span>${action ? `<button type="button">${action}</button>` : ""}</div>`;
export const composer = ({ text = "", hint = t("shell.composer.placeholder"), live = false } = {}) => `<div class="composer"><span class="${text ? "" : "hint"}">${text || hint}${live ? '<i class="caret"></i>' : ""}</span>${ib(i("plus", 20), t("shell.composer.actions"))}${text ? ib(i("arrow-up", 20), t("shell.composer.send"), "", "send") : ib(i("microphone", 20), t("shell.composer.voice.start"), "chat-voice")}</div>`;
export const ringArt = (part, size = 56, w = 6) => { const r = (size - w) / 2; return `<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" fill="none" stroke-width="${w}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}"/><circle class="arc" cx="${size / 2}" cy="${size / 2}" r="${r}" pathLength="100" style="--go:${part * 100}"/></svg>`; };

// ---------------------------------------------------------------- the example: one person and one Tuesday
export const HABITS = {
  wake: { emoji: "⏰", name: () => L("Acordar sem soneca", "Wake up on time"), time: "07:00" },
  pill: { emoji: "💊", name: () => L("Tomar remédio", "Take my medicine"), time: "08:00" },
  water: { emoji: "💧", name: () => L("Beber água", "Drink water"), extra: "2/4" },
  run: { emoji: "👟", name: () => L("Correr", "Go for a run"), time: "18:00" },
  read: { emoji: "📖", name: () => L("Ler", "Read"), time: "21:30" },
  home: { emoji: "🏠", name: () => L("Cuidar da casa", "Take care of the house"), kids: 3 },
  plant: { emoji: "🪴", name: () => L("Regar as plantas", "Water the plants") },
  sweet: { emoji: "🍫", name: () => L("Comer doce à noite", "Sweets at night") },
  bill: { emoji: "🧾", name: () => L("Pagar o boleto", "Pay the bill") },
  photos: { emoji: "📷", name: () => L("Organizar as fotos", "Sort my photos") },
  dentist: { emoji: "🦷", name: () => L("Marcar o dentista", "Book the dentist") },
  drawer: { emoji: "🧦", name: () => L("Arrumar a gaveta", "Tidy the drawer") },
  call: { emoji: "📞", name: () => L("Ligar para a avó", "Call my grandmother") },
  course: { emoji: "🎓", name: () => L("Escolher um curso", "Choose a course") },
  bike: { emoji: "🚲", name: () => L("Consertar a bicicleta", "Fix the bike") },
  stretch: { emoji: "🧘", name: () => L("Alongar", "Stretch") },
};
export const kid = () => [L("Louça", "Dishes"), L("Roupa", "Laundry"), L("Banheiro", "Bathroom")];
/** The habits that have an object of the film. */
export const OBJECT = { wake: "clock", pill: "bottle", water: "glass", run: "shoe", read: "book", home: "house", plant: "plant" };
export const habit = (id, more = {}) => { const it = HABITS[id]; return row({ emoji: it.emoji, name: it.name(), meta: it.time ? at(it.time) : it.extra ? it.extra : it.kids ? t("habits.rowProgress", { done: 0, total: it.kids }) : "", ...more }); };
export const ME = { name: "Marina", mail: () => L("marina@exemplo.com", "marina@example.com") };

/** The habits of a day for the dial. */
export const moons = (ids, more = {}) => ids.map((id) => { const it = HABITS[id]; return { emoji: it.emoji, name: it.name(), prop: OBJECT[id], meta: it.time ? at(it.time) : it.extra ?? (it.kids ? parts(0, it.kids) : ""), kids: Boolean(it.kids), ...more[id] }; });
