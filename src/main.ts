import { MovementAudio } from './movement-audio';
import { surfaceAt } from './world/surface';
import "./style.css";
import * as T from "three";
import { installAtmosphere } from "./engine/atmosphere";
import { Post } from "./engine/post";
import { QUALITY, type Quality } from "./engine/quality";
import { loadWorld } from "./world/data";
import { Landscape } from "./world/landscape";
import { populate } from "./world/populate";
import { Walker } from "./physics";
import { Soundscape } from "./audio";
import { VillageMap } from "./map";
import { VehicleFleet } from "./vehicles/fleet";
import { DrivingHud } from "./vehicles/hud";
import { Profiler, type FrameRecord } from "./engine/profiler";
import { loadPrefs, savePrefs, PACE, type Pace } from "./prefs";
import { Notebook, sightsOf } from "./discoveries";
import { TouchControls } from "./touch";

installAtmosphere();
const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const canvas = $<HTMLCanvasElement>("world");
const enter = $<HTMLButtonElement>("enter");
enter.disabled = true;
const params = new URLSearchParams(location.search);
let quality = (params.get("quality") as Quality) || "standard";
const camera = new T.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 9000);
camera.rotation.order = "YXZ";
const audio = new Soundscape();
const movementAudio = new MovementAudio();
let renderer: T.WebGLRenderer, land: Landscape, walker: Walker, post: Post;
let vehicles: VehicleFleet;
let yaw = Math.PI / 2, pitch = 0, started = false, locked = false, settingsOpen = false, mapOpen = false, ready = false;
/** the walk is on hold while the settings panel or the map sheet is open */
const paused = () => settingsOpen || mapOpen;
let villageMap: VillageMap | null = null;
let elapsed = 0, fps = 0, frames = 0, measure = 0, acc = 0, timeOfDay = 18;
const keys = new Set<string>();
const drivingHud = new DrivingHud($("vehicle-hud"));
const prefs = loadPrefs();
camera.fov = prefs.fov;
let notebook: Notebook | null = null;
let touch: TouchControls | null = null;
/** run toggled from a gamepad (stick click) or the touch button */
let padRun = false;

function fail(e: unknown) {
  console.error(e);
  $("error").hidden = false;
  $("error").textContent = "風景を開始できませんでした。" + (e instanceof Error ? e.message : String(e));
  $("loading").textContent = "読み込みに失敗しました";
}
/** Adaptive resolution: the render scale falls when the frame rate stays under ~45 fps and climbs
 *  back when there is room (0.6-1 of the quality setting's pixel ratio; ?fixedres turns it off). */
let resScale = 1, slowFor = 0, fastFor = 0;
const ADAPT = !params.has("fixedres") && !params.has("capture");
function pixelRatio() {
  const b = QUALITY[quality].pixelRatio;
  return Math.min(devicePixelRatio, b) * resScale;
}
function adaptResolution(fpsNow: number) {
  if (!ADAPT || !started || paused()) return;
  slowFor = fpsNow < 45 ? slowFor + 1 : 0;
  fastFor = fpsNow > 57 ? fastFor + 1 : 0;
  const before = resScale;
  if (slowFor >= 2 && resScale > 0.6) (resScale = Math.max(0.6, resScale * 0.87)), (slowFor = 0);
  else if (fastFor >= 6 && resScale < 1) (resScale = Math.min(1, resScale * 1.07)), (fastFor = 0);
  if (resScale !== before) resize();
}
function resize() {
  if (!renderer) return;
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight, false);
  post.setSize(innerWidth, innerHeight, pixelRatio());
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
function requestLook() {
  if (!ready) return;
  try {
    const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    r?.catch?.(() => undefined);   // no pointer lock: the mouse still looks around without it
  } catch {
    /* pointer lock unavailable: drag to look */
  }
}
function setSettings(open: boolean) {
  settingsOpen = open;
  keys.clear();
  $("settings").hidden = !open;
  if (open) document.exitPointerLock();
  $("resume").hidden = true;
}
function audioLabel() {
  const t = audio.muted || !audio.context ? "オフ" : "オン";
  $("audio").textContent = t;
  $("sound-short").textContent = "♪ " + t;
}
async function toggleAudio() {
  try {
    if (!audio.context) await audio.start();
    else audio.setMuted(!audio.muted);
  } catch (e) {
    console.error(e);
  }
  audioLabel();
}
$("audio").onclick = toggleAudio;
$("sound-short").onclick = toggleAudio;
enter.onclick = () => {
  started = true;
  $("welcome").hidden = true;
  document.body.classList.add("exploring");
  requestLook();
  audio
    .start()
    .then(() => {
      audioLabel();
      // arriving at six o'clock: the chime sounds a little after the walk begins
      if (timeOfDay >= 17.98 && timeOfDay < 18.3) audio.chime(towerPoint(), 16);
    })
    .catch(console.error);
};
canvas.onclick = () => started && !paused() && requestLook();
$("settings-button").onclick = () => setSettings(!settingsOpen);
$("close-settings").onclick = () => setSettings(false);
addEventListener("pointerlockchange", () => {
  locked = document.pointerLockElement === canvas;
  $("crosshair").hidden = !locked;
  $("resume").hidden = true;
  keys.clear();
});
// Looking around: the mouse turns the view as it moves over the scene, no click needed (a click
// still locks the pointer for unlimited turning). Without the lock the cursor stops at the edge of
// the window, so resting it near the left or right edge keeps turning that way.
let dragging = false;
const hover = { x: 0.5, y: 0.5, inside: false };
canvas.addEventListener("pointerdown", () => (dragging = true));
addEventListener("pointerup", () => (dragging = false));
const overUi = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("#settings, #welcome, #map, #minimap, button, input, select, a, label");
addEventListener("mousemove", (e) => {
  if (!started || paused()) return;
  hover.x = e.clientX / innerWidth;
  hover.y = e.clientY / innerHeight;
  hover.inside = !overUi(e.target);
  if (locked || dragging || (hover.inside && prefs.look === "hover")) {
    if (vehicles?.active) { vehicles.look(e.movementX, e.movementY); return; }
    turnView(e.movementX, e.movementY);
  }
});
document.addEventListener("mouseleave", () => (hover.inside = false));
addEventListener("blur", () => (hover.inside = false));
/** turn the view by a pointer movement (px), with the walker's sensitivity and inversion */
function turnView(dx: number, dy: number) {
  const k = 0.0018 * prefs.sensitivity;
  yaw -= dx * k;
  pitch = T.MathUtils.clamp(pitch - dy * k * (prefs.invertY ? -1 : 1), -1.45, 1.45);
}
function edgeTurn(dt: number) {
  if (vehicles?.active || prefs.look !== "hover") return;
  if (locked || !hover.inside || !started || paused()) return;
  const EDGE = 0.06;
  const l = 1 - Math.min(hover.x / EDGE, 1), r = 1 - Math.min((1 - hover.x) / EDGE, 1);
  yaw += (l * l - r * r) * 1.7 * dt;
}
let bookmark: number[] | null = null;
function setFree(v: boolean) {
  if (vehicles?.active) { $<HTMLInputElement>("free").checked = false; return; }
  if (v && !walker.free) bookmark = walker.position.toArray();
  walker.free = v;
  if (!v && bookmark) walker.teleport(bookmark);
  $<HTMLInputElement>("free").checked = v;
}
addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).matches?.("input,select")) return;
  if (["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (ready && started && !paused() && !walker.free) {
    if (e.code === "KeyE") enterOrExit();
    if (e.code === "KeyV" && vehicles.active) toggleDriveView();
    if (e.code === "KeyR" && vehicles.active) { vehicles.reset(); keys.clear(); updateCamera(0); }
  }
  if (e.code === "KeyF" && ready) setFree(!walker.free);
  if (e.code === "Space" && ready && started && !walker.free && !paused() && !vehicles.active) walker.jump();
  if (e.code === "KeyM" && ready && started && !settingsOpen) villageMap?.toggle();
  if (e.code === "KeyH") document.body.classList.toggle("hide-ui");
  if (e.code === "Escape") {
    keys.clear();
    if (mapOpen) villageMap?.toggle(false);
    else if (settingsOpen) setSettings(false);
    else if (started) setSettings(true);
  }
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && vehicles?.active) { keys.clear(); setSettings(true); }
});
$<HTMLInputElement>("free").onchange = (e) => setFree((e.target as HTMLInputElement).checked);
function clockLabel(h: number) {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}
// the village radio plays its evening chime at 18:00 (from the PA horns on the fire lookout)
function towerPoint() {
  const o = land?.world.data.objects.find((x) => x.asset === "hinomi");
  return o ? new T.Vector3(o.position[0], o.position[1] + 11, o.position[2]) : new T.Vector3(90, 18, 70);
}
function setTime(h: number) {
  if (timeOfDay < 18 && h >= 18 && h < 18.4) audio.chime(towerPoint(), 1.5);
  timeOfDay = h;
  land.setTime(h);
  $("time-value").textContent = clockLabel(h);
  $("clock").textContent = clockLabel(h);
  $<HTMLInputElement>("time").value = String(Math.round(h * 60));
}
$<HTMLInputElement>("time").oninput = (e) => setTime(+(e.target as HTMLInputElement).value / 60);
function setQuality(q: Quality) {
  quality = q;
  land.setQuality(q);
  post.setQuality(q);
  $<HTMLSelectElement>("quality").value = q;
  resize();
}
$<HTMLSelectElement>("quality").onchange = (e) => setQuality((e.target as HTMLSelectElement).value as Quality);
$<HTMLInputElement>("diagnostics").onchange = (e) => ($("stats").hidden = !(e.target as HTMLInputElement).checked);
$("open-map").onclick = () => started && villageMap?.toggle(true);
// minimap on/off, remembered in this browser (storage may be unavailable: then it just defaults to on)
const miniBox = $<HTMLInputElement>("show-minimap");
const setMini = (on: boolean) => {
  miniBox.checked = on;
  document.body.classList.toggle("no-minimap", !on);
  try {
    localStorage.setItem("natsukage.minimap", on ? "1" : "0");
  } catch {
    /* private mode */
  }
};
try {
  if (localStorage.getItem("natsukage.minimap") === "0") setMini(false);
} catch {
  /* private mode */
}
miniBox.onchange = () => setMini(miniBox.checked);
function goto(name: string) {
  const l = land.world.data.landmarks[name];
  if (!l) return;
  vehicles?.leaveForTravel();
  walker.teleport(l);
  yaw = -T.MathUtils.degToRad(l[3] ?? 0); // compass azimuth -> camera yaw (forward = -Z at yaw 0)
  pitch = T.MathUtils.degToRad(l[4] ?? 0);
  keys.clear();
  updateCamera(0);
  post?.snapExposure();
}
document.querySelectorAll<HTMLButtonElement>("[data-place]").forEach((b) => (b.onclick = () => (goto(b.dataset.place!), setSettings(false))));

function updateCamera(dt: number) {
  if (vehicles?.updateCamera(camera, dt)) return;
  edgeTurn(dt);
  camera.position.copy(walker.position);
  if (prefs.headBob && !walker.free && walker.grounded && walker.speed > 0.2) camera.position.y += Math.sin(walker.bob * Math.PI * 2) * 0.018 * Math.min(1, walker.speed / 1.5);
  if (prefs.headBob && !walker.free) camera.position.y -= Math.sin(Math.min(1, walker.landing) * Math.PI) * 0.12;
  camera.rotation.set(pitch, yaw, 0);
  void dt;
}
const PLACES: [string, string, (p: T.Vector3) => boolean][] = [
  ["見晴らし", "村を見下ろす、境内の外れ。", (p) => p.y > 40 && p.z > -22],
  ["山上の神社", "杉木立に包まれた、静かな境内。", (p) => p.y > 40],
  ["表参道の石段", "", (p) => p.x > 120 && p.x < 205 && Math.abs(p.z + 40) < 6],
  ["麓の鳥居", "山へと続く、二百段。", (p) => p.x > 92 && p.x <= 124 && Math.abs(p.z + 40) < 14],
  ["川のほとり", "堰の水音と、土手の道。", (p) => Math.abs(p.x - riverX(p.z)) < 16],
  ["山里の集落", "田んぼを渡る、晩夏の風。", () => true],
];
function riverX(z: number) {
  const pts = land.world.data.river.bed.points;
  const i = T.MathUtils.clamp(Math.round((z - pts[0][1]) / (pts[1][1] - pts[0][1])), 0, pts.length - 1);
  return pts[i][0];
}
function placeName(): [string, string] {
  const p = walker.position;
  for (const [name, cap, test] of PLACES)
    if (test(p)) {
      if (name === "表参道の石段") {
        const st = land.world.data.stair;
        const n = Math.round((p.y - EYE_OFFSET - st.footY) / st.rise);
        return [name, `${T.MathUtils.clamp(n, 0, st.steps)} / ${st.steps} 段　木陰を抜けて。`];
      }
      return [name, cap];
    }
  return ["", ""];
}
const EYE_OFFSET = 1.62;
function visitVehicle() {
  if (!ready) return;
  if (walker.free) setFree(false);
  const car = vehicles.visitNearest();
  if (car) { const p = car.sim.position.clone().sub(walker.position); yaw = Math.atan2(-p.x, -p.z); pitch = -.12; }
  keys.clear(); setSettings(false); updateCamera(0); updateVehicleHud();
}
$("find-vehicle").onclick = visitVehicle;
function updateVehicleHud() {
  const active = vehicles.active;
  document.body.classList.toggle("driving", !!active);
  $("vehicle-hud").hidden = !started || paused() || !active;
  $("vehicle-prompt").hidden = !started || paused() || !!active || !vehicles.nearest();
  const shrine = !active && !vehicles.nearest() && started && !paused() && atShrine();
  $("act-prompt").hidden = !shrine;
  touch?.offerUse(active ? "降りる" : vehicles.nearest() ? "乗る" : shrine ? "参る" : null);
  if (active) {
    const speed = active.sim.speed;
    if (Math.abs(speed) < .3 && vehicles.message === "停車してから E で降りる") vehicles.message = "";
    drivingHud.update(speed, active.sim.distance);
    $("vehicle-view").textContent = vehicles.view === "first" ? "一人称" : "三人称";
    $("vehicle-notice").textContent = vehicles.message;
  }
}
/** the walking stick of a gamepad or of the touch screen this step: x right, y forward */
let stick = { x: 0, y: 0 };
function intent() {
  const d = new T.Vector3(
    (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0),
    walker.free ? (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0) : 0,
    (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0),
  );
  if (d.lengthSq() > 0) d.normalize();
  // a stick walks as far as it is tilted (keys always at full pace)
  else if (Math.hypot(stick.x, stick.y) > 0.05) d.set(stick.x, 0, -stick.y).clampLength(0, 1);
  if (walker.free) d.applyEuler(new T.Euler(pitch, yaw, 0, "YXZ"));
  else d.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
  return d;
}
function frame(dt: number, wall: number) {
  elapsed += dt;
  if (!ready) return;
  if (touch?.active && started && !paused()) {
    const l = touch.consumeLook();
    if (vehicles.active) vehicles.look(l.dx, l.dy);
    else turnView(l.dx, l.dy);
  }
  acc = Math.min(acc + dt, 0.2);
  while (acc >= 1 / 60) {
    simulationStep(1 / 60);
    acc -= 1 / 60;
  }
  updateCamera(dt);
  vehicles.sync(); updateVehicleHud();
  const heading = vehicles.active ? new T.Euler().setFromQuaternion(vehicles.active.sim.rotation, "YXZ").y + Math.PI : yaw;
  villageMap?.update(walker.position.x, walker.position.z, heading, performance.now());
  if (started && !paused() && !walker.free) {
    const at = vehicles.active?.sim.position ?? walker.position;
    if (notebook?.visit(at.x, at.z)) audio.notice();
  }
  land.update(dt, elapsed);
  audio.update(camera, land.world, timeOfDay);
  const ap = vehicles.active?.sim.position ?? walker.position;
  movementAudio.update(audio, paused() ? 0 : dt, paused() ? 0 : Math.abs(vehicles.active?.sim.speed ?? walker.speed), !!vehicles.active && !paused(), walker.grounded && !walker.free && !paused(), surfaceAt(land.world.data, ap.x, ap.z));
  post.updateRays(camera, land.lighting.sunDir, land.lighting.elevation, quality);
  renderer.info.reset();
  post.draw(dt);
  measure += wall;
  frames++;
  if (measure > 0.7) {
    fps = Math.round(frames / measure);
    frames = measure = 0;
    adaptResolution(fps);
    const [n, c] = placeName();
    $("place-name").textContent = n;
    $("place-caption").textContent = c;
    const info = renderer.info.render;
    $("stats").textContent = `${fps} fps · ${quality}${resScale < 1 ? ` ×${resScale.toFixed(2)}` : ""}\n${info.triangles.toLocaleString()} tris / ${info.calls} calls\n${camera.position
      .toArray()
      .map((v) => v.toFixed(1))
      .join(", ")}\n${walker.free ? "FREE" : walker.grounded ? "GROUNDED" : "AIR"} · ${audio.status}`;
  }
}
/** in front of the offertory box, facing the hall: a bow, the bell and two claps */
let prayedAt = -1e9;
function atShrine() {
  const o = land.world.data.objects.find((x) => x.asset === "saisen");
  if (!o || vehicles.active || walker.free) return false;
  const dx = o.position[0] - walker.position.x, dz = o.position[2] - walker.position.z, d = Math.hypot(dx, dz);
  if (d > 4.2 || d < 0.4 || Math.abs(walker.position.y - 1.62 - o.position[1]) > 1.5) return false;
  // facing it: the view's forward is (-sin yaw, -cos yaw)
  return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d > 0.55;
}
function pray() {
  if (elapsed - prayedAt < 5) return;
  prayedAt = elapsed;
  audio.pray();
  const el = $("toast");
  el.innerHTML = "<small>熊野神社</small><strong>お参りしました</strong><span>二礼、二拍手、一礼。</span>";
  el.hidden = false;
  el.classList.remove("out");
  setTimeout(() => el.classList.add("out"), 4200);
  setTimeout(() => (el.hidden = true), 4900);
}
function enterOrExit() {
  if (!vehicles.active && !vehicles.nearest() && atShrine()) return pray();
  if (vehicles.active) {
    const q = vehicles.active.sim.rotation;
    if (vehicles.exit()) { yaw = new T.Euler().setFromQuaternion(q, "YXZ").y + Math.PI; pitch = 0; }
  } else vehicles.enter();
  keys.clear(); updateCamera(0); updateVehicleHud();
}
function toggleDriveView() { vehicles.toggleView(); updateCamera(0); updateVehicleHud(); }
/** A gamepad (standard mapping). Walking: left stick walks, right stick looks, A jumps, a click of
 *  the left stick (or holding the right trigger) runs. Driving: left stick steers, right trigger
 *  drives, left trigger brakes and reverses, B is the brake. Y gets in and out, X switches the
 *  driving view, Back opens the map and Start the settings. */
const padWas: boolean[] = [];
function gamepad() {
  const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected && p.mapping === "standard");
  if (!pad) return null;
  const pressed = (i: number) => { const now = !!pad.buttons[i]?.pressed, edge = now && !padWas[i]; padWas[i] = now; return edge; };
  const dz = (v: number, dead = 0.14) => (Math.abs(v) < dead ? 0 : Math.sign(v) * (Math.abs(v) - dead) / (1 - dead));
  if (ready && started) {
    if (pressed(9)) setSettings(!settingsOpen);
    if (pressed(8) && !settingsOpen) villageMap?.toggle();
  }
  if (ready && started && !paused() && !walker.free) {
    if (pressed(3)) enterOrExit();
    if (pressed(2) && vehicles.active) toggleDriveView();
    if (pressed(0) && !vehicles.active) walker.jump();
    if (pressed(10)) padRun = !padRun;
  }
  const x = pad.axes[0] ?? 0;
  const steer = Math.sign(dz(x)) * Math.abs(dz(x)) ** 1.6;
  return {
    steer, throttle: (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0), brake: !!pad.buttons[1]?.pressed,
    walk: { x: dz(pad.axes[0] ?? 0, 0.18), y: -dz(pad.axes[1] ?? 0, 0.18) },
    look: { x: dz(pad.axes[2] ?? 0, 0.12), y: dz(pad.axes[3] ?? 0, 0.12) },
    run: (pad.buttons[7]?.value ?? 0) > 0.5,
  };
}
function simulationStep(dt: number) {
  const pad = gamepad();
  const ts = touch?.move ?? { x: 0, y: 0 };
  if (vehicles.active) {
    if (!started || paused()) return;
    const kThrottle = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const kSteer = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    vehicles.step(dt, {
      throttle: kThrottle || (pad && Math.abs(pad.throttle) > 0.05 ? pad.throttle : 0) || ts.y,
      steer: kSteer || (pad?.steer ?? 0) || ts.x,
      brake: keys.has("Space") || !!pad?.brake,
    });
    return;
  }
  // the stick of a gamepad, else of the touch screen; the right stick turns the view
  stick = pad && Math.hypot(pad.walk.x, pad.walk.y) > 0.05 ? pad.walk : ts;
  if (pad && started && !paused()) {
    const k = 2.6 * prefs.sensitivity * dt;
    yaw -= pad.look.x * k;
    pitch = T.MathUtils.clamp(pitch - pad.look.y * k * 0.75 * (prefs.invertY ? -1 : 1), -1.45, 1.45);
  }
  const run = keys.has("ShiftLeft") || keys.has("ShiftRight") || padRun || !!pad?.run || !!touch?.run;
  walker.move(started && !paused() ? intent() : new T.Vector3(), dt, run);
  // (a stick let go stops the toggled run, as on most pads)
  if (padRun && Math.hypot(stick.x, stick.y) < 0.05) padRun = false;
}
let last = performance.now();
const CAPTURE = params.has("capture");
function loop(t: number) {
  if (CAPTURE) return; // capture mode renders only on explicit request (offline review)
  const wall = (t - last) / 1000, dt = Math.min(wall, 0.1);
  last = t;
  try {
    frame(dt, wall);
  } catch (e) {
    ready = false;
    fail(e);
  }
  requestAnimationFrame(loop);
}
/** Offline measurement (tools/perf/profile.mjs): `frames` fixed 1/60 s steps of one motion, each
 *  timed by stage with the draw calls and triangles of the main and shadow passes. */
type ProfileOpts = { renderEvery?: number; stageSync?: boolean; frames: number; warm?: number; mode: "idle" | "turn" | "move" | "drive"; path?: number[][]; speed?: number; eye?: number; pitch?: number; turnRate?: number };
let profiler: Profiler | null = null;
function runProfile(o: ProfileOpts) {
  if (!profiler) {
    profiler = new Profiler(renderer);
    profiler.wrapPost(post);
  }
  const p = profiler, dt = 1 / 60;
  p.stageSync = o.stageSync ?? true;
  // arc-length walk along the path (x, y, z ground points), eye height above it
  const pts = o.path ?? [], cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
  const at = (s: number) => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const a = pts[i - 1], b = pts[i], f = Math.min(1, Math.max(0, (s - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6)));
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, z: a[2] + (b[2] - a[2]) * f, dx: b[0] - a[0], dz: b[2] - a[2] };
  };
  const motion = (i: number) => {
    if (o.mode === "turn") yaw += ((o.turnRate ?? 90) * Math.PI / 180) * dt;
    else if (o.mode === "move" && pts.length > 1) {
      const q = at(Math.min(cum[cum.length - 1], (o.speed ?? 6) * i * dt));
      walker.teleport([q.x, q.y + (o.eye ?? 1.7), q.z]);
      yaw = -Math.atan2(q.dx, -q.dz);
      if (o.pitch !== undefined) pitch = o.pitch * Math.PI / 180;
    } else if (o.mode === "drive") vehicles.step(dt, { throttle: 1, steer: 0, brake: false });
  };
  const records: FrameRecord[] = [];
  const total = (o.warm ?? 0) + o.frames;
  let farDraws = 0;
  p.systems.clear();
  for (let i = 0; i < total; i++) {
    p.enabled = true;
    const t0 = p.begin();
    p.time("sim", () => motion(i));
    p.time("update", () => {
      vehicles.sync(); updateVehicleHud();
      updateCamera(dt);
      land.update(dt, (elapsed += dt));
      post.updateRays(camera, land.lighting.sunDir, land.lighting.elevation, quality);
      const heading = vehicles.active ? new T.Euler().setFromQuaternion(vehicles.active.sim.rotation, "YXZ").y + Math.PI : yaw;
      villageMap?.update(walker.position.x, walker.position.z, heading, performance.now());
    });
    // (the CPU side runs every step; the GPU draws every `renderEvery`-th: SwiftShader takes seconds a frame)
    const draw = i % (o.renderEvery ?? 1) === 0 || i < (o.warm ?? 0);
    if (draw) {
      renderer.info.reset();
      post.draw(dt);
    }
    const rec = JSON.parse(JSON.stringify(p.end(t0))) as FrameRecord & { drawn?: boolean };
    rec.drawn = draw;
    records.push(rec);
    if (i === (o.warm ?? 0) - 1) (p.systems.clear(), (farDraws = land.lighting.farDraws));
  }
  farDraws = land.lighting.farDraws - farDraws;
  p.enabled = false;
  const n = o.frames, systems: Record<string, number[]> = {};
  for (const [k, v] of p.systems) systems[k] = v.map((x) => Math.round(x / n));
  const targets = [
    ...land.lighting.csm.lights.map((l) => l.shadow.map).filter(Boolean),
    post.target, post.aoRT, post.blurRT, post.raysRT, ...post.bloomDown, ...post.bloomUp,
  ] as T.WebGLRenderTarget[];
  return { warm: records.slice(0, o.warm ?? 0), records: records.slice(o.warm ?? 0), systems, memory: p.memory(land.scene, targets), position: camera.position.toArray(), vehicle: vehicles.state.speed,
    /** far shadow cascades redrawn during the recorded frames; terrain blocks made so far */
    farDraws, terrain: { ...land.terrain.stats } };
}
/** the walker's preferences: settings panel <-> prefs (saved in this browser) */
function applyPrefs() {
  const pace = PACE[prefs.pace];
  if (walker) (walker.walkSpeed = pace.walk), (walker.runSpeed = pace.run);
  if (vehicles) vehicles.walkFov = prefs.fov;
  if (camera.fov !== prefs.fov && !vehicles?.active) (camera.fov = prefs.fov), camera.updateProjectionMatrix();
  $<HTMLSelectElement>("pref-pace").value = prefs.pace;
  $<HTMLSelectElement>("pref-look").value = prefs.look;
  $<HTMLInputElement>("pref-sens").value = String(prefs.sensitivity);
  $("pref-sens-value").textContent = prefs.sensitivity.toFixed(1);
  $<HTMLInputElement>("pref-fov").value = String(prefs.fov);
  $("pref-fov-value").textContent = `${prefs.fov}°`;
  $<HTMLInputElement>("pref-invert").checked = prefs.invertY;
  $<HTMLInputElement>("pref-bob").checked = prefs.headBob;
  savePrefs(prefs);
}
$<HTMLSelectElement>("pref-pace").onchange = (e) => ((prefs.pace = (e.target as HTMLSelectElement).value as Pace), applyPrefs());
$<HTMLSelectElement>("pref-look").onchange = (e) => ((prefs.look = (e.target as HTMLSelectElement).value as "hover" | "click"), applyPrefs());
$<HTMLInputElement>("pref-sens").oninput = (e) => ((prefs.sensitivity = +(e.target as HTMLInputElement).value), applyPrefs());
$<HTMLInputElement>("pref-fov").oninput = (e) => ((prefs.fov = +(e.target as HTMLInputElement).value), applyPrefs());
$<HTMLInputElement>("pref-invert").onchange = (e) => ((prefs.invertY = (e.target as HTMLInputElement).checked), applyPrefs());
$<HTMLInputElement>("pref-bob").onchange = (e) => ((prefs.headBob = (e.target as HTMLInputElement).checked), applyPrefs());
function showSights() {
  if (!notebook) return;
  const nb = notebook;
  $("sights-count").textContent = `${nb.count} / ${nb.sights.length}`;
  const ul = $("sights-list");
  ul.innerHTML = "";
  for (const s of nb.sights) {
    const li = document.createElement("li");
    const found = nb.found.has(s.key);
    li.textContent = found ? s.name : "？？？";
    li.classList.toggle("found", found);
    ul.append(li);
  }
  villageMap?.setMarks(nb.sights.map((s) => ({ x: s.x, z: s.z, found: nb.found.has(s.key), name: s.name })));
}
async function boot() {
  renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    ready = false;
    fail(Error("WebGL context lost"));
  });
  const progress = (p: number, label: string) => {
    $("loading").textContent = `${label}　${Math.round(p * 100)}%`;
    ($("load-bar").firstElementChild as HTMLElement).style.width = `${Math.round(p * 100)}%`;
  };
  progress(0.01, "地形データを読み込んでいます");
  const world = await loadWorld();
  land = new Landscape(renderer, camera, world);
  land.quality = quality;
  land.lib.setCoverage(quality !== "low");   // alpha-to-coverage needs the MSAA that "low" goes without
  post = new Post(renderer, land.scene, camera);
  post.setQuality(quality);
  resize();
  const physics = Walker.create(world);
  await land.load(progress);
  await populate(land, progress);
  walker = await physics;
  applyPrefs();
  vehicles = new VehicleFleet(land, walker);
  vehicles.walkFov = prefs.fov;
  progress(.96, "車両を準備しています");
  await vehicles.load();
  progress(0.98, "仕上げています");
  await land.lib.ready();
  const start = params.get("place") ?? "foot";
  goto(start);
  setTime(params.has("time") ? +params.get("time")! : world.data.environment.defaultTime);
  // Compile every shader before the first visible frame, including those of objects hidden now (the
  // far LODs, the near model of a car, the far ground's material): otherwise each compiles the first
  // time it comes into view, a stall in the middle of a turn or a drive.
  land.update(0, 0);
  {
    const hidden: T.Object3D[] = [];
    land.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const probe = new T.Mesh(new T.PlaneGeometry(1, 1), land.terrain.farMaterial);
    land.scene.add(probe);
    renderer.compile(land.scene, camera);
    land.scene.remove(probe);
    probe.geometry.dispose();
    for (const o of hidden) o.visible = false;
  }
  // the village map: places to go are the destinations of the settings panel
  const places = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-place]"))
    .map((b) => ({ key: b.dataset.place!, name: b.textContent!.trim(), l: world.data.landmarks[b.dataset.place!] }))
    .filter((p) => p.l)
    .map((p) => ({ key: p.key, name: p.name, x: p.l[0], z: p.l[2] }));
  villageMap = new VillageMap(places, (key) => goto(key), (open) => {
    mapOpen = open;
    keys.clear();
    if (open) {
      document.exitPointerLock();
      setSettings(false);
    }
  });
  villageMap.load().catch((e) => console.warn("map unavailable", e));
  // the notebook of sights: found ones are listed in the settings and ringed on the map
  notebook = new Notebook(sightsOf(world.data), showSights);
  showSights();
  $("sights-reset").onclick = () => notebook?.reset();
  // touch controls, from the first touch on the scene
  touch = new TouchControls(canvas, {
    jump: () => !vehicles.active && walker.jump(),
    map: () => villageMap?.toggle(),
    use: () => enterOrExit(),
    enabled: () => ready && started && !paused(),
  });
  ready = true;
  enter.disabled = false;
  $("loading").textContent = "準備ができました";
  (window as unknown as { __satoyama: unknown }).__satoyama = {
    get ready() {
      return ready;
    },
    get state() {
      return {
        position: walker.position.toArray(),
        groundHeight: world.height.sample(walker.position.x, walker.position.z),
        grounded: walker.grounded,
        free: walker.free,
        triangles: renderer.info.render.triangles,
        calls: renderer.info.render.calls,
        fps,
        audio: audio.status,
        steps: world.data.steps.length,
        time: timeOfDay,
        place: placeName()[0],
        vehicle: vehicles.state,
      };
    },
    teleport: (name: string) => goto(name),
    look: (y: number, p: number) => {
      yaw = y;
      pitch = p;
      updateCamera(0);
    },
    lookCompass: (az: number, p: number) => {
      yaw = -T.MathUtils.degToRad(az);
      pitch = T.MathUtils.degToRad(p);
      updateCamera(0);
    },
    walk: (x: number, z: number, n: number, run = false) => {
      const d = new T.Vector3(x, 0, z);
      if (d.lengthSq()) d.normalize();
      for (let i = 0; i < n; i++) walker.move(d, 1 / 60, run);
      updateCamera(0);
      return walker.position.toArray();
    },
    place: (x: number, y: number, z: number) => { vehicles.leaveForTravel(); walker.teleport([x, y, z]); },
    visitVehicle,
    /** Deterministic stepping uses the same keyboard, pause and physics path as live play. */
    advance: (n: number) => {
      for (let i = 0; i < n; i++) simulationStep(1 / 60);
      vehicles.sync(); updateCamera(0); updateVehicleHud();
      return vehicles.state;
    },
    get vehicleSystem() { return vehicles; },
    profile: (o: ProfileOpts) => runProfile(o),
    /** put the nearest car on the prefectural road (first-person, engine on) for the driving profile */
    seatDriver: (z = 20) => {
      if (!vehicles.active) { visitVehicle(); enterOrExit(); }
      const sim = vehicles.active!.sim;
      const road = world.data.roads.find((r) => r.class === "prefectural")!.points as number[][];
      let i = road.findIndex((p) => p[2] >= z); i = Math.max(1, Math.min(road.length - 2, i));
      const p = road[i], next = road[i + 1], yw = Math.atan2(next[0] - p[0], next[2] - p[2]);
      sim.body.setTranslation({ x: p[0], y: p[1] + sim.spec.centerHeight + .08, z: p[2] }, true);
      sim.body.setRotation({ x: 0, y: Math.sin(yw / 2), z: 0, w: Math.cos(yw / 2) }, true);
      if (vehicles.view !== "first") vehicles.toggleView();
      for (let k = 0; k < 90; k++) vehicles.step(1 / 60, { throttle: 0, steer: 0, brake: true });
      vehicles.sync(); updateCamera(0);
      return vehicles.state;
    },
    jumpWalk: (x: number, z: number, n: number, run = true) => {
      const d = new T.Vector3(x, 0, z);
      if (d.lengthSq()) d.normalize();
      let peak = -1e9;
      const y0 = walker.position.y;
      walker.jump();
      for (let i = 0; i < n; i++) {
        walker.move(d, 1 / 60, run);
        peak = Math.max(peak, walker.position.y - y0);
      }
      updateCamera(0);
      return { position: walker.position.toArray(), peak, grounded: walker.grounded };
    },
    setFree: (v: boolean) => setFree(v),
    setTime,
    /** test hooks for the soundscape (headless checks) */
    startAudio: () => audio.start(),
    chime: () => audio.chime(towerPoint(), 0),
    setQuality,
    renderFrames: (n: number) => {
      post.snapExposure();
      for (let i = 0; i < n; i++) {
        vehicles.sync(); updateVehicleHud();
        updateCamera(0);
        land.update(1 / 60, (elapsed += 1 / 60));
        post.updateRays(camera, land.lighting.sunDir, land.lighting.elevation, quality);
        renderer.info.reset();
        post.draw(1 / 60);
      }
      const heading = vehicles.active ? new T.Euler().setFromQuaternion(vehicles.active.sim.rotation, "YXZ").y + Math.PI : yaw;
      villageMap?.update(walker.position.x, walker.position.z, heading, performance.now(), true);
      return renderer.info.render.triangles;
    },
    /** main-pass triangle estimate per system (before frustum culling), shadow casters separately */
    breakdown: () => {
      const out: Record<string, { tris: number; shadow: number }> = {};
      land.scene.traverse((o) => {
        const m = o as T.Mesh;
        if (!m.isMesh || !m.visible) return;
        const g = m.geometry;
        const per = (g.index ? g.index.count : g.attributes.position.count) / 3;
        const inst = (m as T.InstancedMesh).isInstancedMesh ? (m as T.InstancedMesh).count : (g as T.InstancedBufferGeometry).isInstancedBufferGeometry ? (g as T.InstancedBufferGeometry).instanceCount : 1;
        const mat = m.material as T.Material;
        const key = m.name ? m.name.replace(/_\d+(_lod\d)?$/, "$1").replace(/^(architecture|props)\/.*/, "$1") : (mat.customProgramCacheKey?.() ?? "").split("|").pop() || mat.type;
        const e = (out[key] ??= { tris: 0, shadow: 0 });
        e.tris += per * inst;
        if (m.castShadow) e.shadow += per * inst;
      });
      return Object.fromEntries(Object.entries(out).sort((a, b) => b[1].tris - a[1].tris).map(([k, v]) => [k, { tris: Math.round(v.tris), shadow: Math.round(v.shadow) }]));
    },
    get scene() {
      return land.scene;
    },
    /** lighting/post objects, for tuning from the console */
    get land() {
      return land;
    },
    get post() {
      return post;
    },
    get camera() {
      return camera;
    },
    get world() {
      return world.data;
    },
  };
  requestAnimationFrame((t) => {
    last = t;
    loop(t);
  });
}
boot().catch(fail);
