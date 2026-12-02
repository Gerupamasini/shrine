// Quick check of the controls (dev server running): pace, sights, prefs, touch, gamepad.
import { chromium } from "playwright";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://127.0.0.1:5173/?quality=low&fixedres");
await page.waitForFunction(() => window.__satoyama?.ready, null, { timeout: 600000 });
await page.evaluate(() => { localStorage.clear(); });
await page.evaluate(() => document.getElementById("enter").click());
page.setDefaultTimeout(300000);
const r = {};
// walking pace: 2 s of walking east on flat ground
r.pace = await page.evaluate(() => {
  const g = window.__satoyama;
  g.place(60, 8, 30);
  const a = g.walk(0, 1, 5);
  const b = g.walk(0, 1, 120);
  return Math.hypot(b[0] - a[0], b[2] - a[2]) / 2;
});
// a sight: the lookout
r.sight = await page.evaluate(async () => {
  const g = window.__satoyama;
  g.teleport("lookout");
  // (the live loop notes it on its next frame; SwiftShader frames take seconds)
  for (let i = 0; i < 200 && !document.getElementById("toast").textContent; i++) await new Promise((res) => setTimeout(res, 250));
  return { toast: document.getElementById("toast").textContent, count: document.getElementById("sights-count").textContent, stored: localStorage.getItem("natsukage.sights") };
});
// preferences persist
await page.evaluate(() => document.exitPointerLock());
await page.keyboard.press("Escape");
await page.evaluate(() => { const s = document.getElementById("pref-pace"); s.value = "brisk"; s.dispatchEvent(new Event("change")); const f = document.getElementById("pref-fov"); f.value = "70"; f.dispatchEvent(new Event("input")); });
r.prefs = await page.evaluate(() => ({ stored: localStorage.getItem("natsukage.prefs"), fov: window.__satoyama.camera.fov }));
await page.keyboard.press("Escape");
// gamepad: a stub pad pushing the left stick forward
r.pad = await page.evaluate(() => {
  const g = window.__satoyama;
  g.place(60, 8, 30);
  g.lookCompass(0, 0);
  const pad = { connected: true, mapping: "standard", axes: [0, -1, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(navigator, "getGamepads", { value: () => [pad], configurable: true });
  const a = g.state.position;
  g.advance(120);
  const b = g.state.position;
  Object.defineProperty(navigator, "getGamepads", { value: () => [], configurable: true });
  return { moved: Math.hypot(b[0] - a[0], b[2] - a[2]), north: a[2] - b[2] };
});
// touch: the overlay shows on the first touch
await page.touchscreen.tap(700, 300);
r.touch = await page.evaluate(() => ({ shown: !document.getElementById("touch").hidden, body: document.body.classList.contains("touching"), at: document.elementFromPoint(700, 300)?.id }));
// at the offertory box, facing the hall: the prompt, then E
r.shrine = await page.evaluate(async () => {
  const g = window.__satoyama;
  g.place(241.8, 43.62, -40);
  g.lookCompass(90, 0);
  for (let i = 0; i < 120 && document.getElementById("act-prompt").hidden; i++) await new Promise((res) => setTimeout(res, 250));
  const prompt = !document.getElementById("act-prompt").hidden;
  await new Promise((res) => setTimeout(res, 6000));   // (let the sight's own note pass)
  document.body.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", bubbles: true }));
  document.body.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE", bubbles: true }));
  return { prompt, toast: document.getElementById("toast").textContent };
});
r.errors = errors;
console.log(JSON.stringify(r, null, 1));
await browser.close();
