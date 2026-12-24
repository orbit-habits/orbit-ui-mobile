// The words of the screens. Each text comes from the app, in the two languages, and new-words.json holds the ones that the redesign changes. L() holds only the example data and the captions of this page.
const [words, icons] = await Promise.all(["words.json", "icons.json"].map((f) => fetch(f).then((r) => r.json())));
export const page = { lang: "pt-BR", mode: "dark" };
export const L = (pt, en) => (page.lang === "en" ? en : pt);

/** The end of the group that starts at `from`, where text[from] is "{". */
const close = (text, from) => { let deep = 0; for (let i = from; i < text.length; i += 1) { if (text[i] === "{") deep += 1; if (text[i] === "}") { deep -= 1; if (!deep) return i; } } return text.length; };
function fill(text, v, count) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "#" && count !== undefined) { out += count; continue; }
    if (text[i] !== "{") { out += text[i]; continue; }
    const end = close(text, i);
    const [, name, kind, rest] = text.slice(i + 1, end).match(/^\s*(\w+)\s*(?:,\s*(\w+)\s*,\s*([\s\S]*))?$/) ?? [];
    i = end;
    if (!kind) { out += v[name] ?? ""; continue; }
    const options = {};
    for (let j = 0; j < rest.length; j += 1) if (rest[j] === "{") { const stop = close(rest, j); options[rest.slice(0, j).trim().split(/\s|\}/).pop()] = rest.slice(j + 1, stop); rest.slice(stop); j = stop; }
    const value = v[name];
    out += fill(kind === "plural" ? options[`=${value}`] ?? (Number(value) === 1 ? options.one : options.other) ?? options.other : options[value] ?? options.other, v, kind === "plural" ? value : count);
  }
  return out;
}
export const t = (key, v = {}) => {
  const text = words[page.lang][key];
  if (text === undefined) { console.error(`no text: ${key}`); return key; }
  return fill(text, v).replace(/<(terms|privacy|queryText)>([\s\S]*?)<\/\1>/g, (_, tag, inner) => (tag === "queryText" ? inner : `<u>${inner}</u>`));
};
export const i = (name, size = 22, stroke = 1.9) => `<svg class="i" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

/** The clock of the person: 24 hours in Portuguese, 12 hours in English. */
export const at = (time) => { if (page.lang !== "en") return time; const [h, m] = time.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
/** The example has one day: a Tuesday, December 22. */
export const DAY = new Date(2026, 11, 22);
export const plus = (n) => new Date(2026, 11, 22 + n);
export const tell = (date, how) => new Intl.DateTimeFormat(page.lang, how).format(date);
export const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
export const dayMonth = (n = 0) => tell(plus(n), { day: "numeric", month: "long" });
export const price = { month: () => L("R$ 29,90", "$9.99"), year: () => L("R$ 199", "$69.99"), eq: () => L("R$ 16,58", "$5.83"), off: () => L(44, 41) };
