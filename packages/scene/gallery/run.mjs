// Dev only: bundles the gallery, serves it, and takes one picture of each act with a headless Chrome.
//   node packages/scene/gallery/run.mjs <out folder> [dark|light|orange] [t]
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const [out = join(here, "out"), mode = "dark", t = "2.4"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const bundle = join(out, "gallery.js");
await build({ entryPoints: [join(here, "page.js")], bundle: true, format: "esm", outfile: bundle, logLevel: "error" });
const html = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#222;display:flex;flex-wrap:wrap;gap:8px"><script type=module src=/gallery.js></script>`;
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/") return res.writeHead(200, { "content-type": "text/html" }).end(html);
  if (path === "/gallery.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(readFileSync(bundle));
  if (path.startsWith("/things/")) return res.writeHead(200).end(readFileSync(join(here, "../src", path)));
  res.writeHead(404).end();
}).listen(0);
const port = server.address().port;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 1 });
page.on("console", (m) => console.log("page:", m.text()));
page.on("pageerror", (e) => console.log("page error:", e.message));
await page.goto(`http://localhost:${port}/?mode=${mode}&t=${t}`);
await page.waitForSelector("body[data-done]", { state: "attached", timeout: 900000 });
for (const screen of await page.locator("section.screen").all()) {
  const name = await screen.getAttribute("data-act");
  await screen.screenshot({ path: join(out, `web-${mode}-${name}.png`) });
}
writeFileSync(join(out, `times-${mode}.json`), JSON.stringify(await page.evaluate(() => window.__times)));
await page.screenshot({ path: join(out, `web-${mode}-all.png`), fullPage: true });
await browser.close();
server.close();
console.log("done", out);
