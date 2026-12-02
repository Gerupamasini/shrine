// Main/shadow calls and triangles at a view with systems toggled off one at a time (dev server running):
//   node tools/dev/shadowsplit.mjs place az pitch name,name,...
import { chromium } from "playwright";
const [place, az, pitch, names] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://127.0.0.1:${process.env.PORT || 5173}/?quality=standard&capture&fixedres`);
await page.waitForFunction(() => window.__satoyama?.ready, null, { timeout: 600000 });
const r = await page.evaluate(([place, az, pitch, names]) => {
  const g = window.__satoyama;
  g.teleport(place); g.lookCompass(+az, +pitch); g.setTime(18);
  const measure = () => { const p = g.profile({ frames: 2, warm: 1, mode: "idle", stageSync: false }); const x = p.records[p.records.length - 1]; return { main: x.main, shadow: x.shadow }; };
  const out = { all: measure() };
  for (const n of names.split(",")) {
    const hit = [];
    g.scene.traverse((o) => { if (o.name === n || o.name.startsWith(n)) hit.push(o); });
    const was = hit.map((o) => o.castShadow);
    hit.forEach((o) => { o.traverse((c) => (c.castShadow = false)); });
    out["noShadow:" + n] = { n: hit.length, ...measure() };
    hit.forEach((o, i) => o.traverse((c) => (c.castShadow = was[i])));
  }
  return out;
}, [place, az, pitch, names]);
console.log(JSON.stringify(r, null, 0).replace(/\},"/g, '},\n"'));
await browser.close();
