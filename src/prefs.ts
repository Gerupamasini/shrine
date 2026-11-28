/**
 * The walker's own preferences, kept in this browser: how fast a walk is, how the mouse turns the
 * view, how wide the view is and whether the head bobs. (Storage may be unavailable - a private
 * window, a blocked site - then the defaults simply hold for this visit.)
 */
export type Pace = "slow" | "normal" | "brisk";
export type Prefs = {
  /** mouse / stick turning, x1 = the original 0.0018 rad per pixel */
  sensitivity: number;
  invertY: boolean;
  /** vertical field of view, degrees */
  fov: number;
  headBob: boolean;
  /** walking pace (m/s): slow 1.4 is a real stroll; normal and brisk cover the valley sooner */
  pace: Pace;
  /** "hover": the view turns as the mouse moves over it; "click": only while the pointer is locked */
  look: "hover" | "click";
};

export const PACE: Record<Pace, { walk: number; run: number; label: string }> = {
  slow: { walk: 1.4, run: 5.5, label: "ゆっくり" },
  normal: { walk: 2.3, run: 6.5, label: "ふつう" },
  brisk: { walk: 3.2, run: 7.8, label: "はやめ" },
};

const KEY = "natsukage.prefs";
export const DEFAULTS: Prefs = { sensitivity: 1, invertY: false, fov: 60, headBob: true, pace: "normal", look: "hover" };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Prefs>;
      return {
        sensitivity: clamp(Number(p.sensitivity ?? DEFAULTS.sensitivity), 0.3, 3),
        invertY: !!p.invertY,
        fov: clamp(Number(p.fov ?? DEFAULTS.fov), 45, 80),
        headBob: p.headBob ?? DEFAULTS.headBob,
        pace: p.pace && p.pace in PACE ? p.pace : DEFAULTS.pace,
        look: p.look === "click" ? "click" : "hover",
      };
    }
  } catch {
    /* storage unavailable or a stale value: defaults */
  }
  return { ...DEFAULTS };
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

function clamp(v: number, a: number, b: number) {
  return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : a;
}
