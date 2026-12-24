// Writes the ready file of each habit for the app of a phone, from its small file.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { HABIT_FILES } from "../src/index.js";
import { shapesOf } from "../src/habits.js";
import { writePlain } from "./write-plain.js";

const things = new URL("../src/things/", import.meta.url);
mkdirSync(new URL("plain/", things), { recursive: true });
for (const name of HABIT_FILES) {
  const small = gunzipSync(readFileSync(new URL(`${name}.bin`, things)));
  writeFileSync(new URL(`plain/${name}.bin`, things), writePlain(await shapesOf(small)));
}
