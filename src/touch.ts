/**
 * Touch controls for phones and tablets: a stick that appears under the left thumb (walk, or steer
 * and drive), the right side of the screen turns the view, and buttons to jump, run, open the map
 * and get in or out of a car. Shown on the first touch (a mouse never sees them).
 */
export class TouchControls {
  /** stick, -1..1: x right, y forward */
  move = { x: 0, y: 0 };
  run = false;
  active = false;
  private look = { dx: 0, dy: 0 };
  private stickId: number | null = null;
  private lookId: number | null = null;
  private origin = { x: 0, y: 0 };
  private lastLook = { x: 0, y: 0 };
  private root: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;
  private useBtn: HTMLButtonElement;
  constructor(
    private surface: HTMLElement,
    actions: { jump: () => void; map: () => void; use: () => void; enabled: () => boolean },
  ) {
    this.root = document.getElementById("touch")!;
    this.base = this.root.querySelector(".stick")!;
    this.knob = this.root.querySelector(".knob")!;
    this.useBtn = this.root.querySelector("#touch-use")!;
    const btn = (id: string, fn: () => void) => {
      const b = this.root.querySelector<HTMLButtonElement>(id)!;
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (actions.enabled()) fn();
      });
    };
    btn("#touch-jump", actions.jump);
    btn("#touch-map", actions.map);
    btn("#touch-use", actions.use);
    btn("#touch-run", () => {
      this.run = !this.run;
      this.root.querySelector("#touch-run")!.classList.toggle("on", this.run);
    });
    const opts = { passive: false } as AddEventListenerOptions;
    surface.addEventListener("touchstart", (e) => this.start(e, actions.enabled()), opts);
    surface.addEventListener("touchmove", (e) => this.moveTo(e), opts);
    surface.addEventListener("touchend", (e) => this.end(e), opts);
    surface.addEventListener("touchcancel", (e) => this.end(e), opts);
  }
  /** look deltas (px) since the last call */
  consumeLook() {
    const d = { ...this.look };
    this.look.dx = this.look.dy = 0;
    return d;
  }
  /** the "get in / out" button is offered only next to a car or while driving */
  offerUse(label: string | null) {
    this.useBtn.hidden = !label;
    if (label) this.useBtn.textContent = label;
  }
  private show() {
    if (this.active) return;
    this.active = true;
    document.body.classList.add("touching");
    this.root.hidden = false;
  }
  private start(e: TouchEvent, enabled: boolean) {
    this.show();
    if (!enabled) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < innerWidth * 0.45 && this.stickId === null) {
        this.stickId = t.identifier;
        this.origin = { x: t.clientX, y: t.clientY };
        this.base.style.left = `${t.clientX}px`;
        this.base.style.top = `${t.clientY}px`;
        this.base.classList.add("on");
        this.knob.style.transform = "translate(-50%, -50%)";
      } else if (this.lookId === null) {
        this.lookId = t.identifier;
        this.lastLook = { x: t.clientX, y: t.clientY };
      }
    }
    e.preventDefault();
  }
  private moveTo(e: TouchEvent) {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stickId) {
        const R = 56;
        let dx = t.clientX - this.origin.x, dy = t.clientY - this.origin.y;
        const l = Math.hypot(dx, dy);
        if (l > R) (dx *= R / l), (dy *= R / l);
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        const dead = 0.12, m = Math.min(1, l / R);
        const k = m < dead ? 0 : (m - dead) / (1 - dead) / Math.max(m, 1e-6);
        this.move = { x: (dx / R) * k, y: (-dy / R) * k };
      } else if (t.identifier === this.lookId) {
        this.look.dx += (t.clientX - this.lastLook.x) * 1.6;
        this.look.dy += (t.clientY - this.lastLook.y) * 1.6;
        this.lastLook = { x: t.clientX, y: t.clientY };
      }
    }
    e.preventDefault();
  }
  private end(e: TouchEvent) {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.stickId) {
        this.stickId = null;
        this.move = { x: 0, y: 0 };
        this.base.classList.remove("on");
      } else if (t.identifier === this.lookId) this.lookId = null;
    }
  }
}
