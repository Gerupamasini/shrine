// Eye adaptation check: the metered mean scene luminance and the exposure factor at views
// (dev server running): node tools/exposure.mjs name:place:az:pitch ...
import { chromium } from "playwright";
const views = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
await page.goto(`http://127.0.0.1:5173/?quality=standard&capture`);
await page.waitForFunction(() => window.__satoyama?.ready, null, { timeout: 600000 });
for (const v of views) {
  const [name, place, az, pitch] = v.split(":");
  const r = await page.evaluate(([place, az, pitch]) => {
    const g = window.__satoyama;
    if (place.includes(",")) { const [x, y, z] = place.split(",").map(Number); g.setFree(true); g.place(x, y, z); } else g.teleport(place);
    g.lookCompass(+az, +pitch);
    g.renderFrames(2);
    return g.post.meteredExposure();
  }, [place, az, pitch]);
  console.log(name, JSON.stringify(r));
}
await browser.close();
