// Стекло фонарной (#90): дождь заливает (`glass` 0 → 1 по `weather.rain`, `GLASS`), луч рассеивается —
// `beamRadius(lamp, glass)` съедает радиус «в луче», ореол и блик рисует `beam.ts`; мах пальцем
// (`wipe`) протирает. Единственный писатель signal'а `glass`; шлёт `glass` `wet` / `clear`.
//
// Картинка — слой прямо на стекле окна (широкая грань и две боковые, чуть внутри стекла — стойки
// переплёта его закрывают): дымка и капли с потёками, текстуры сгенерированы раз (сид фиксирован),
// анимация — только альфой. Слой разрезан на `STRIPS` полос со своей альфой: мах прогоняет по стеклу
// светлую полосу «тряпки» (`glass-wipe`), за ней полосы чистые и затягиваются снова, пока идёт дождь.
// Подсказка «протри стекло» — при первом `wet` за запуск (виджет поверх сцены).
import { Clock, clock } from "../core/clock"
import { GLASS, LAMP } from "../core/controls"
import { bus, evt } from "../core/events"
import { glass, phase, stage, weather } from "../core/state"
import { rng } from "./bay"
import { WINDOW_DEPTH } from "./world"

/** Углы граней окна от оси кадра (°): боковая, широкая (±45°), боковая — как `ROOM.corners` в `world.ts`. */
const CORNERS = [-67.5, -45, 45, 67.5]
/** Радиус слоя — чуть внутри стекла (`ROOM.glassR`). */
const R = WINDOW_DEPTH / Math.cos(Math.PI / 4) - 0.02
/** Высоты слоя от `LAMP.y`: подоконник и чуть выше верхнего края кадра. */
const Y0 = -0.5
const Y1 = 3
/** Полос по ширине окна (своя альфа у каждой — протёртая полоса). */
const STRIPS = 12
/** Текстуры: px по ширине всего окна и по высоте. */
const TW = 512
const TH = 256

const LOOK = {
  /** Мах: за сколько с «тряпка» проходит окно, её ширина (м) и яркость (0…1) — на залитом стекле; на
   *  чистом — `wipeDry` от неё. Тусклая: в 2 м от камеры полоса во всю высоту окна, у боковых граней
   *  (под углом) растягивается на треть кадра — ярче читалась бы засветом, а не тряпкой. */
  wipeTime: 0.45,
  wipeWidth: 0.55,
  wipeAlpha: 0.26,
  wipeDry: 0.35,
  /** 1/с — как быстро протёртая полоса затягивается: без дождя / ещё × `weather.rain`. */
  refill: 0.15,
  refillRain: 0.85,
  /** Свежие капли (второй слой) — период «дыхания», с. */
  dropsPeriod: 3.2,
  /** На рассвете (этап `dawn`, ещё ночь) и после неё стекло высыхает, 1/с: от полного — за ~3 с. */
  dry: 0.33,
}

type P2 = [number, number]
const around = (deg: number): P2 => {
  const a = (deg * Math.PI) / 180
  return [LAMP.x + R * Math.sin(a), LAMP.z - R * Math.cos(a)]
}

/** Ломаная окна: точки углов и длины граней. `at(s)` — точка и направление грани на длине `s`. */
const PTS = CORNERS.map(around)
const SEG = PTS.slice(1).map((q, i) => Math.hypot(q[0] - PTS[i][0], q[1] - PTS[i][1]))
const TOTAL = SEG.reduce((a, b) => a + b, 0)
const at = (s: number): { p: P2; seg: number } => {
  let rest = Math.max(0, Math.min(TOTAL, s))
  for (let i = 0; i < SEG.length; i++) {
    if (rest <= SEG[i] || i === SEG.length - 1) {
      const k = Math.min(1, rest / SEG[i])
      const a = PTS[i], b = PTS[i + 1]
      return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], seg: i }
    }
    rest -= SEG[i]
  }
  return { p: PTS[PTS.length - 1], seg: SEG.length - 1 }
}

/** Полоса окна от `s0` до `s1` (м по ломаной): квады по граням, u — доля всей ширины, v — 0 у подоконника. */
const stripGeometry = (s0: number, s1: number): Geometry => {
  const cuts = [s0]
  let acc = 0
  for (const l of SEG) {
    acc += l
    if (acc > s0 + 1e-4 && acc < s1 - 1e-4) cuts.push(acc)
  }
  cuts.push(s1)
  const vs: number[] = [], ns: number[] = [], uv: number[] = [], ix: number[] = []
  const y0 = LAMP.y + Y0, y1 = LAMP.y + Y1
  for (let c = 0; c + 1 < cuts.length; c++) {
    const a = at(cuts[c]).p
    const b = at(cuts[c + 1]).p
    const ua = cuts[c] / TOTAL, ub = cuts[c + 1] / TOTAL
    // нормаль — к фонарю (камере)
    const mx = (a[0] + b[0]) / 2 - LAMP.x, mz = (a[1] + b[1]) / 2 - LAMP.z
    const ml = Math.hypot(mx, mz) || 1
    const n = vs.length / 3
    vs.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1])
    for (let k = 0; k < 4; k++) ns.push(-mx / ml, 0, -mz / ml)
    uv.push(ua, 0, ub, 0, ub, 1, ua, 1)
    ix.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  return new Geometry(new Float32Array(vs), new Float32Array(ns), new Uint16Array(ix), new Float32Array(uv))
}

/** Квад в локальной плоскости XY (нормаль +Z), ширина 1 по X, высота `h`, низ в y = 0. */
const quad = (h: number): Geometry =>
  new Geometry(
    new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, h, 0, -0.5, h, 0]),
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    new Uint16Array([0, 1, 2, 0, 2, 3]),
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  )

/** Холст RGBA во float с наложением «поверх». Ряд 0 — низ (v = 0 у подоконника). */
class Canvas4 {
  readonly c = new Float32Array(TW * TH * 4)
  over(i: number, j: number, r: number, g: number, b: number, a: number): void {
    if (i < 0 || j < 0 || i >= TW || j >= TH || a <= 0) return
    const k = (j * TW + i) * 4
    const da = this.c[k + 3]
    const oa = a + da * (1 - a)
    if (oa <= 0) return
    this.c[k] = (r * a + this.c[k] * da * (1 - a)) / oa
    this.c[k + 1] = (g * a + this.c[k + 1] * da * (1 - a)) / oa
    this.c[k + 2] = (b * a + this.c[k + 2] * da * (1 - a)) / oa
    this.c[k + 3] = oa
  }
  /** Капля: тёмный обод (преломление), светлое тело, белый блик слева сверху. */
  drop(x: number, y: number, r: number, k = 1): void {
    const x0 = Math.floor(x - r - 1), x1 = Math.ceil(x + r + 1)
    const y0 = Math.floor(y - r - 1), y1 = Math.ceil(y + r + 1)
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const d = Math.hypot(i + 0.5 - x, j + 0.5 - y) / r
        if (d > 1.05) continue
        const edge = Math.max(0, Math.min(1, (1.05 - d) / 0.12))
        if (d > 0.7) this.over(i, j, 70, 92, 146, 0.34 * edge * k)
        else this.over(i, j, 214, 226, 250, 0.22 * k)
        const h = Math.hypot(i + 0.5 - (x - 0.3 * r), j + 0.5 - (y + 0.34 * r)) / Math.max(0.6, 0.34 * r)
        if (h < 1) this.over(i, j, 255, 255, 255, 0.75 * (1 - h * h) * k)
      }
  }
  texture(): Texture {
    const px = new Uint8Array(TW * TH * 4)
    for (let k = 0; k < px.length; k++) px[k] = Math.round(Math.max(0, Math.min(1, (k & 3) === 3 ? this.c[k] : this.c[k] / 255)) * 255)
    return Texture.fromPixels(TW, TH, px)
  }
}

/** Залитое стекло: дымка (гуще к подоконнику), капли и потёки — дорожки в дымке. Сид фиксирован. */
const wetTexture = (): Texture => {
  const rnd = rng(9001)
  const cv = new Canvas4()
  // потёки: сначала решаем, где бегут, — вдоль них дымка смыта
  const runs: { x: number; top: number; len: number; w: number; ph: number }[] = []
  for (let n = 0; n < 16; n++) {
    const len = 24 + rnd() * 90
    runs.push({ x: rnd() * TW, top: 30 + rnd() * (TH - 10), len, w: 0.55 + rnd() * 0.5, ph: rnd() * 6.28 })
  }
  const wob = (r: (typeof runs)[0], j: number): number => r.x + 1.4 * Math.sin(j * 0.07 + r.ph) + 0.6 * Math.sin(j * 0.19 + r.ph * 2)
  // дымка: крупные пятна низкой частоты, гуще к низу
  const blobs = Array.from({ length: 14 }, () => ({ x: rnd() * TW, y: rnd() * TH, r: 40 + rnd() * 90, a: rnd() }))
  for (let j = 0; j < TH; j++)
    for (let i = 0; i < TW; i++) {
      let m = 0.2 + 0.14 * Math.pow(1 - j / TH, 2)
      for (const b of blobs) {
        const d = Math.hypot(i - b.x, (j - b.y) * 1.6) / b.r
        if (d < 1) m += 0.08 * (b.a - 0.4) * (1 - d * d)
      }
      for (const r of runs) {
        if (j > r.top || j < r.top - r.len) continue
        const d = Math.abs(i - wob(r, j))
        if (d < r.w + 3) m *= 0.25 + 0.75 * Math.min(1, (d - r.w) / 3 + 0.2)
      }
      cv.over(i, j, 178, 196, 232, Math.max(0, Math.min(0.4, m)))
    }
  // потёк: тонкая светлая дорожка с тёмным краем, внизу — тяжёлая капля, по пути — бусины
  for (const r of runs) {
    for (let j = Math.floor(r.top - r.len); j <= r.top; j++) {
      const x = wob(r, j)
      for (let i = Math.floor(x - r.w - 1); i <= Math.ceil(x + r.w + 1); i++) {
        const d = Math.abs(i + 0.5 - x)
        if (d < r.w * 0.6) cv.over(i, j, 226, 236, 255, 0.4)
        else if (d < r.w + 0.6) cv.over(i, j, 70, 92, 146, 0.22)
      }
      if (rnd() < 0.025) cv.drop(x, j, r.w * 1.6)
    }
    cv.drop(wob(r, r.top - r.len), r.top - r.len, r.w * 1.8 + 1.1)
  }
  // капли: много мелких, немного крупных
  for (let n = 0; n < 700; n++) cv.drop(rnd() * TW, rnd() * TH, 0.7 + 2.3 * Math.pow(rnd(), 2.4), 0.9)
  return cv.texture()
}

/** Свежие капли — второй слой без дымки: «дышит» альфой, капли будто садятся и стекают. */
const dropsTexture = (): Texture => {
  const rnd = rng(9002)
  const cv = new Canvas4()
  for (let n = 0; n < 320; n++) cv.drop(rnd() * TW, rnd() * TH, 0.8 + 2.2 * Math.pow(rnd(), 2), 1)
  return cv.texture()
}

/** «Тряпка»: светлая вертикальная полоса с мягкими краями и ярким передним краем. */
const wipeTexture = (): Texture => {
  const W = 32, H = 8
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W
      const a = Math.pow(Math.sin(Math.PI * u), 2) * (0.55 + 0.45 * u)
      const k = (j * W + i) * 4
      px[k] = 236
      px[k + 1] = 244
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * a)
    }
  return Texture.fromPixels(W, H, px)
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")

/** Подсказка «протри стекло» — один раз за запуск, при первом `wet`. */
const mountHint = (scene: Scene): { show: () => void; hide: () => void } => {
  const body = font("nunito")
  const box = UIRow(
    UIText("Стекло залило — махни пальцем по экрану, протри").named("glass-hint").style({
      fontFamily: body, fontSize: 16, fontWeight: 700, color: "#f2f5ff",
    }),
  ).style({ opacity: 0, px: 18, py: 7, borderRadius: 16, bgColor: "rgba(10,20,44,0.62)", pointerEvents: "none" })
  const widget = UIWidget(box).style({
    bottom: 64, left: 0, right: 0, alignItems: "center", pointerEvents: "none",
    display: () => (phase.value === "night" ? "flex" : "none"),
  })
  scene.widgets.append(widget)
  let shown = false
  let up = false
  const hide = (): void => {
    if (!up) return
    up = false
    box.animateTo({ opacity: 0, duration: 300 })
  }
  const show = (): void => {
    if (shown) return
    shown = true
    up = true
    evt("glass", "hint")
    box.animateTo({
      opacity: [0, 1, 1, 1, 1, 0],
      transform: ["translateY(6px)", "translateY(0px)", "translateY(0px)", "translateY(0px)", "translateY(0px)", "translateY(-4px)"],
      duration: 5200,
    })
  }
  return { show, hide }
}

type Strip = { wet: Mesh; drops: Mesh; s: number; clear: number; key: number }

export class Glass extends System<"glass"> {
  static after = [Clock]
  private strips: Strip[] = []
  private rag!: Mesh
  /** Мах: 0…1 — где «тряпка» (доля ломаной), < 0 — не идёт; направление. */
  private sweep = -1
  private dir = 1
  private time = 0
  private state: "wet" | "clear" = "clear"
  private hint!: { show: () => void; hide: () => void }

  protected onAttach(): void {
    const scene = this.scene
    const wet = wetTexture()
    const drops = dropsTexture()
    for (let i = 0; i < STRIPS; i++) {
      const s0 = (TOTAL * i) / STRIPS, s1 = (TOTAL * (i + 1)) / STRIPS
      const g = stripGeometry(s0, s1)
      const mk = (name: string, map: Texture): Mesh => {
        const m = Mesh.from(g, {
          name,
          material: Material.unlit({ color: "#ffffff00", map, transparent: true, doubleSided: true }),
          castShadows: false,
          renderPriority: 6,
        })
        m.visible = false
        return m
      }
      this.strips.push({ wet: mk("glass-wet", wet), drops: mk("glass-drops", drops), s: (s0 + s1) / 2, clear: 0, key: -1 })
    }
    this.rag = Mesh.from(quad(Y1 - Y0), {
      name: "glass-wipe",
      material: Material.unlit({ color: "#ffffff00", map: wipeTexture(), transparent: true, doubleSided: true }),
      castShadows: false,
      renderPriority: 7,
    })
    this.rag.visible = false
    scene.add(...this.strips.flatMap((s) => [s.wet, s.drops]), this.rag)
    this.hint = mountHint(scene)

    bus.on("night", () => {
      glass.value = 0
      this.state = "clear"
      this.sweep = -1
      this.time = 0
      for (const s of this.strips) s.clear = 0
    })
    bus.on("wipe", (n) => {
      // нечётный мах — слева направо, чётный — обратно (разворот пальца — следующий мах)
      this.dir = n % 2 === 1 ? 1 : -1
      this.sweep = 0
      this.hint.hide() // протёр — подсказка сделала своё
      this.set(glass.value - GLASS.perWipe)
    })
    // рассвет: дождь кончился — стекло сохнет, «протри» уже не к месту
    bus.on("stage", (s) => {
      if (s === "dawn") this.hint.hide()
    })
  }

  /** Записать `glass` и события на переходах (wet ≥ `wetFrom`, clear < `clearBelow`). */
  private set(v: number): void {
    const g = Math.max(0, Math.min(1, v))
    if (g !== glass.value) glass.value = g
    if (this.state === "clear" && g >= GLASS.wetFrom) {
      this.state = "wet"
      evt("glass", "wet", "v=" + g.toFixed(2))
      bus.emit("glass", "wet")
      if (stage.value !== "dawn") this.hint.show()
    } else if (this.state === "wet" && g < GLASS.clearBelow) {
      this.state = "clear"
      evt("glass", "clear", "v=" + g.toFixed(2))
      bus.emit("glass", "clear")
    }
  }

  update(): void {
    const dt = clock.dt
    const ph = phase.value
    const w = weather.value
    if (ph === "night" && stage.value !== "dawn") {
      const boost = 1 + (GLASS.stormBoost - 1) * Math.max(0, Math.min(1, w.wind))
      this.set(glass.value + dt * GLASS.fillRate * w.rain * boost)
    } else if (ph !== "paused" && glass.value > 0) this.set(glass.value - dt * LOOK.dry)
    if (ph === "paused") return
    this.time += dt

    // «тряпка» идёт по окну; полосы, которые она прошла, — чистые
    if (this.sweep >= 0) {
      this.sweep = Math.min(1, this.sweep + dt / LOOK.wipeTime)
      const pos = this.dir > 0 ? this.sweep : 1 - this.sweep
      for (const s of this.strips) if (this.dir > 0 ? s.s / TOTAL <= pos : s.s / TOTAL >= pos) s.clear = 1
      if (this.sweep >= 1) this.sweep = -1
      else {
        const { p: xz, seg } = at(pos * TOTAL)
        const a = PTS[seg], b = PTS[seg + 1]
        this.rag.position = [xz[0] + (LAMP.x - xz[0]) * 0.01, LAMP.y + Y0, xz[1] + (LAMP.z - xz[1]) * 0.01]
        this.rag.eulerAngles = [0, (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI, 0]
        this.rag.scale = [this.dir * LOOK.wipeWidth, 1, 1]
        const fade = Math.sin(Math.PI * Math.min(1, this.sweep))
        const wet = LOOK.wipeDry + (1 - LOOK.wipeDry) * Math.min(1, glass.value * 1.5)
        this.rag.material.color = "#ffffff" + hex2(255 * LOOK.wipeAlpha * wet * (0.35 + fade * 0.65))
      }
    }
    const ragOn = this.sweep >= 0 && ph === "night"
    if (this.rag.visible !== ragOn) this.rag.visible = ragOn

    const refill = LOOK.refill + LOOK.refillRain * w.rain
    const g = glass.value
    const breathe = 0.5 + 0.5 * Math.sin((2 * Math.PI * this.time) / LOOK.dropsPeriod)
    // на рассвете камера вылетает из фонарной (`finale.ts`) — слой стекла висел бы в воздухе
    const show = ph === "night"
    for (const s of this.strips) {
      if (s.clear > 0 && this.sweep < 0) s.clear = Math.max(0, s.clear - dt * refill)
      const a = show ? g * (1 - s.clear) : 0
      const key = Math.round(a * 100) * 100 + Math.round(breathe * 20)
      if (key === s.key) continue
      s.key = key
      const qa = Math.round(a * 100) / 100
      const on = qa > 0.005
      if (s.wet.visible !== on) s.wet.visible = on
      if (s.drops.visible !== on) s.drops.visible = on
      if (!on) continue
      s.wet.material.color = "#ffffff" + hex2(255 * qa)
      s.drops.material.color = "#ffffff" + hex2(255 * qa * (0.25 + 0.75 * (Math.round(breathe * 20) / 20)))
    }
  }
}
