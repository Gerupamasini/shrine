// Main-pass triangle estimate per system at a view (dev server running): node tools/dev/breakdown.mjs place az pitch
import { chromium } from "playwright";
const [place, az, pitch] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
await page.goto(`http://127.0.0.1:5173/?quality=standard&capture`);
await page.waitForFunction(() => window.__satoyama?.ready, null, { timeout: 600000 });
const r = await page.evaluate(([place, az, pitch]) => {
  const g = window.__satoyama;
  g.teleport(place);
  g.lookCompass(+az, +pitch);
  g.renderFrames(2);
  return { state: g.state, parts: Object.entries(g.breakdown()).slice(0, 14) };
}, [place, az, pitch]);
console.log(JSON.stringify({ tris: r.state.triangles, calls: r.state.calls }), "\n" + r.parts.map(([k, v]) => `${k.padEnd(28)} ${String(v.tris).padStart(9)} ${String(v.shadow).padStart(9)}`).join("\n"));
await browser.close();
