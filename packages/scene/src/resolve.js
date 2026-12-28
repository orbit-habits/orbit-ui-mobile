// Turns the spec of a screen ({ act, options }, the contract of the kit) into an act. `options.target` is the first name that the act
// stands on (the seat, the sky or the query), `options.names` and `options.name` are the objects. `options.with` holds more specs that play at the same time.
import { acts } from "./acts.js";

const SKY = new Set(["guide", "prize", "system", "hello", "line", "lift", "beside", "alarm", "mail", "present", "cup", "frost", "chain", "nap", "busy", "tumble", "search", "split", "done", "sorry", "device", "goalFlag"]);

/** `spec` is an act already, or `{ act: "perch", options: { target: "title", looks: [...] } }`. */
export function actOf(spec) {
  if (typeof spec === "function") return spec;
  const { target, names, name, with: more = [], ...rest } = spec.options ?? {};
  if (more.length > 0) return acts.both(actOf({ ...spec, options: { ...spec.options, with: [] } }), ...more.map(actOf));
  const make = acts[spec.act];
  if (!make) throw new Error(`No scene act named ${spec.act}`);
  switch (spec.act) {
    case "dial":
    case "center":
    case "home":
      return make({ name, ...rest });
    case "onTitle":
      return make(rest.looks ?? [], rest);
    case "perch":
    case "walk":
    case "flag":
    case "stairs":
      return make(target ?? (spec.act === "perch" ? "title" : "cell"), rest);
    case "prize":
    case "thing":
      return make(target ?? (spec.act === "prize" ? "sky" : "hub"), name, rest);
    case "tiles":
    case "things":
      return make(target ?? "cell", names ?? [], rest);
    default:
      return SKY.has(spec.act) ? make(target ?? "sky", { name, ...rest }) : make(...[target, rest].filter((v) => v !== undefined));
  }
}
