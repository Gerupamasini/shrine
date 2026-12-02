import type { WorldData } from "./world/data";

/**
 * Sights to come upon on the walk (見どころ). Each is a spot of the valley with a radius; walking
 * into it for the first time notes it in the walker's notebook (kept in this browser), shows its
 * name with a line about it, and marks it on the map. The map shows the ones not found yet as
 * hollow rings, so there is always somewhere to head for.
 */
export type Sight = { key: string; name: string; line: string; x: number; z: number; r: number };

const KEY = "natsukage.sights";

/** The sights, placed from the world's own data (landmarks and objects), in walking order. */
export function sightsOf(d: WorldData): Sight[] {
  const out: Sight[] = [];
  const lm = d.landmarks;
  const obj = (asset: string) => d.objects.find((o) => o.asset === asset);
  const add = (key: string, name: string, line: string, p: number[] | undefined, r = 14) => {
    if (p) out.push({ key, name, line, x: p[0], z: p[2], r });
  };
  const st = d.stair;
  add("torii", "麓の鳥居", "ここから二百段。杉の木陰が続く。", lm.foot, 12);
  add("stair-top", "二百段の上", `蹴上げ${Math.round(st.rise * 1000) / 10}cm、${st.steps}段を登りきった。`, [st.x1 + 2, st.topY, st.z], 7);
  add("haiden", "熊野神社の拝殿", "鈴の緒が夕風に揺れている。", obj("haiden")?.position, 12);
  add("shinboku", "御神木", "注連縄の巻かれた大杉。", obj("shimenawa-tree")?.position, 9);
  add("lookout", "村を望む場所", "夕暮れの上沢が一望できる。", lm.lookout, 9);
  add("temizuya", "手水舎", "柄杓の水が冷たい。", obj("temizuya")?.position, 7);
  add("hinomi", "火の見櫓", "六時になると、ここから夕焼け小焼けが流れる。", obj("hinomi")?.position, 12);
  add("post", "郵便局", "赤い丸ポストが店先に立つ。", obj("post-office")?.position, 14);
  add("bus", "バス停", "一日に数本の町営バス。", obj("bus-stop")?.position, 9);
  add("phone", "電話ボックス", "十円玉が積んである。", obj("phone-box")?.position, 7);
  add("bridge", "川に架かる橋", "欄干から堰の水音が聞こえる。", lm.river, 14);
  add("weir", "堰", "用水路へ水を分ける固定堰。", lm.weir, 16);
  add("tanada", "川向の棚田", "斜面に段々の田が重なる。", lm.tanada, 22);
  add("temple", "瑞雲寺", "本堂の前に六地蔵が並ぶ。", obj("tera-hondo")?.position, 18);
  add("shoro", "鐘楼", "夕方の鐘はもう撞き終えた。", obj("tera-shoro")?.position, 9);
  add("bunko", "分校", "夏休みの校庭は静か。", obj("bunko")?.position, 16);
  add("sawa", "沢の砂防えん堤", "白い落ち口から沢が下る。", lm.sawa, 16);
  add("tunnel", "上沢隧道", "トンネルの奥へ県道が続く。", obj("tunnel")?.position, 16);
  add("clinic", "診療所", "村の南の外れ。", lm.clinic, 14);
  add("jizo", "辻の地蔵", "赤い前掛けの地蔵が道を見守る。", obj("jizo")?.position, 7);
  // Shimohara: the hamlet's middle along the valley, east of the prefectural road
  const shimo = d.hamlets?.find((h) => h.name === "shimohara");
  const road = d.roads.find((r) => r.class === "prefectural")?.points;
  if (shimo && road) {
    const p = road.reduce((a, b) => (Math.abs(b[2] - shimo.z) < Math.abs(a[2] - shimo.z) ? b : a));
    add("shimohara", "下原", "谷が開けた下流の集落。", [p[0] + 60, 0, shimo.z], 45);
  }
  return out;
}

export class Notebook {
  found = new Set<string>();
  private toastEl: HTMLElement;
  private timer = 0;
  constructor(public sights: Sight[], private onChange: () => void) {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) for (const k of JSON.parse(raw) as string[]) if (sights.some((s) => s.key === k)) this.found.add(k);
    } catch {
      /* storage unavailable: a fresh notebook */
    }
    this.toastEl = document.getElementById("toast")!;
  }
  get count() {
    return this.found.size;
  }
  /** Note any sight the walker has just come to (x, z); returns it, if one. */
  visit(x: number, z: number): Sight | null {
    for (const s of this.sights) {
      if (this.found.has(s.key)) continue;
      if ((x - s.x) ** 2 + (z - s.z) ** 2 > s.r * s.r) continue;
      this.found.add(s.key);
      try {
        localStorage.setItem(KEY, JSON.stringify([...this.found]));
      } catch {
        /* private mode */
      }
      this.toast(s);
      this.onChange();
      return s;
    }
    return null;
  }
  reset() {
    this.found.clear();
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* private mode */
    }
    this.onChange();
  }
  private toast(s: Sight) {
    const el = this.toastEl;
    el.innerHTML = "";
    const k = document.createElement("small");
    k.textContent = `見どころ ${this.count} / ${this.sights.length}`;
    const h = document.createElement("strong");
    h.textContent = s.name;
    const p = document.createElement("span");
    p.textContent = s.line;
    el.append(k, h, p);
    el.hidden = false;
    el.classList.remove("out");
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      el.classList.add("out");
      this.timer = window.setTimeout(() => (el.hidden = true), 700);
    }, 4200);
  }
}
