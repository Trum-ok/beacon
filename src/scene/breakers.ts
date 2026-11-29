// Прибой у берегов: вдоль ближнего берега (`nearshore.ts`) и уреза обоих мысов (`coast.ts`) к берегу
// идут гребни — тонкая светлая линия зыби, у берега гребень рушится в белую пену, пена накатывает на
// урез и тает. Залив читается бухтой с живыми берегами, а не водой, обрезанной сушей.
// Дёшево: одна сетка (лента на гребень, 2 вершины поперёк), один unlit-материал, одна текстура
// «фаза жизни гребня × поперёк ленты» — вершины только сдвигаются, ~30 раз в секунду волнового времени.
// Детерминированно: всё от `waveTime()` и фиксированного шума — та же ночь кадр в кадр.
import { HARBOR, SHORE } from "../core/controls"
import { phase, weather } from "../core/state"
import { newWaveFrame, waveFrame, waveY } from "../core/wave"
import { capeSpan, capeWater } from "./coast"
import { shoreZ } from "./nearshore"
import { waveTime, Weather } from "./weather"

/** Гребни: на отрезок берега `crests` штук вразбег; период `period` с, гребень рождается в `reach` м от
 *  уреза, пена шириной до `foam` м — тихо / в шторм. `lag` — доля периода, на которую гребень вдоль берега
 *  опаздывает по шуму с шагом `lagStep` м (косой, гнутый гребень); `jitter` — рваность пены (сдвиг фазы
 *  по шуму с шагом `jitterStep` м, у каждого наката свой). `lift` — над водой, м + доля высоты зыби. */
const BREAK = {
  crests: 3,
  period: [6.5, 4.2] as [number, number],
  reach: [8, 13] as [number, number],
  foam: [3.5, 6.5] as [number, number],
  line: 1.1,
  lag: 0.22,
  lagStep: 26,
  jitter: 0.16,
  jitterStep: 2.6,
  /** Рваный край пены: поперёк ленты сдвиг на ± `rag` её ширины по шуму с шагом `ragStep` м. */
  rag: 0.4,
  ragStep: 1.7,
  lift: 0.1,
  liftAmp: 1.3,
  /** Сила пены 0…255: тихо / в шторм; на рассвете × `dawn`. */
  alpha: [225, 255] as [number, number],
  dawn: 0.7,
  color: "#eaf3ff",
  /** Шаг точек вдоль берега, м; концы отрезка сужаются на `taper` м. */
  step: 2,
  taper: 6,
  hz: 30,
}

/** Отрезки берега: ближний — слева и справа от гавани (за молами вода тихая), x от / до; мысы — `u` от / до
 *  (видимая из фонарной часть, дальше гребни мельче пикселя). */
const NEAR: [number, number][] = [
  [-44, HARBOR.x - HARBOR.width / 2 - 7],
  [HARBOR.x + HARBOR.width / 2 + 7, 44],
]
/** Мысы — от места, где к ним подходит ближний берег (`shoreZ(±44)`), до z = −170. */
const CAPE_Z: [number, number] = [SHORE.z - 15, -170]

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (a: number, b: number, v: number): number => {
  const k = clamp01((v - a) / (b - a))
  return k * k * (3 - 2 * k)
}
const lerp = (r: [number, number], k: number): number => r[0] + (r[1] - r[0]) * k

const hash = (i: number, s: number): number => {
  const v = Math.sin(i * 127.1 + s * 311.7 + 3.1) * 43758.5453
  return v - Math.floor(v)
}
/** Гладкий шум 0…1 по вещественному `x` (зерно `s`). */
const noise = (x: number, s: number): number => {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return hash(i, s) + (hash(i + 1, s) - hash(i, s)) * u
}

/** Сила пены по фазе жизни гребня `s` 0…1 и месту поперёк ленты `a` (0 — к берегу, 1 — к морю): сначала
 *  тонкая линия зыби у переднего края, потом обрушение — ярко, и пена расползается шире и тает на урезе. */
const strength = (s: number, a: number): number => {
  const line = 0.06 + 0.16 * smooth(0.25, 0.6, s)
  const life = s < 0.6 ? line * smooth(0, 0.12, s) : s < 0.72 ? line + (1 - line) * smooth(0.6, 0.72, s) : 1 - smooth(0.74, 1, s)
  const thin = Math.exp(-Math.pow((a - 0.25) / 0.22, 2))
  const wash = smooth(0, 0.12, a) * (1 - smooth(0.45, 1, a)) * (0.75 + 0.25 * (1 - a))
  const k = smooth(0.58, 0.78, s)
  return life * (thin + (wash - thin) * k)
}

/** Пустые поля текстуры поперёк (доля): окно ленты сдвигается в них — край пены рваный. */
const PAD = 0.25

const surfTexture = (): Texture => {
  const W = 64
  const H = 32
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      // v = 0 — последний ряд данных (desktop): ряд j ↔ v = 1 − (j + 0.5) / H; лента — v от `PAD` до 1 − `PAD`,
      // поля по краям пустые (туда уходит рваный край)
      const a = (1 - (j + 0.5) / H - PAD) / (1 - 2 * PAD)
      const k = (j * W + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = a < 0 || a > 1 ? 0 : Math.round(255 * clamp01(strength((i + 0.5) / W, a)))
    }
  return Texture.fromPixels(W, H, px)
}

/** Точка уреза: где, нормаль к морю, путь вдоль берега (м), сужение к концам 0…1. */
type Pt = { x: number; z: number; nx: number; nz: number; arc: number; end: number }

const strip = (at: (k: number) => [number, number], n: number, sea: [number, number]): Pt[] => {
  const raw: [number, number][] = []
  for (let i = 0; i <= n; i++) raw.push(at(i / n))
  const pts: Pt[] = []
  let arc = 0
  for (let i = 0; i <= n; i++) {
    const a = raw[Math.max(0, i - 1)]
    const b = raw[Math.min(n, i + 1)]
    const tx = b[0] - a[0]
    const tz = b[1] - a[1]
    const m = Math.hypot(tx, tz) || 1
    // перпендикуляр к касательной — та сторона, где море (`sea` — точка в заливе)
    let nx = -tz / m
    let nz = tx / m
    if ((sea[0] - raw[i][0]) * nx + (sea[1] - raw[i][1]) * nz < 0) {
      nx = -nx
      nz = -nz
    }
    if (i > 0) arc += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1])
    pts.push({ x: raw[i][0], z: raw[i][1], nx, nz, arc, end: 0 })
  }
  for (const p of pts) p.end = smooth(0, BREAK.taper, Math.min(p.arc, arc - p.arc))
  return pts
}

export class Breakers extends System<"breakers"> {
  static after = [Weather]
  private segs: Pt[][] = []
  private geo!: Geometry
  private pos!: Float32Array
  private uv!: Float32Array
  private mesh!: Mesh
  private mat!: Material
  private wf = newWaveFrame()
  private tick = -1
  private alphaKey = -1

  protected onAttach(): void {
    const sea: [number, number] = [0, -45]
    for (const [a, b] of NEAR) {
      const n = Math.max(2, Math.round((b - a) / BREAK.step))
      this.segs.push(strip((k) => {
        const x = a + (b - a) * k
        return [x, shoreZ(x)]
      }, n, sea))
    }
    for (let c = 0; c < 2; c++) {
      const [zn, zt] = capeSpan(c)
      const u0 = (zn - CAPE_Z[0]) / (zn - zt)
      const u1 = (zn - CAPE_Z[1]) / (zn - zt)
      this.segs.push(strip((k) => capeWater(c, u0 + (u1 - u0) * k), 70, [0, -60]))
    }
    let pts = 0
    for (const s of this.segs) pts += s.length
    const verts = pts * BREAK.crests * 2
    const pos = new Float32Array(verts * 3)
    const nrm = new Float32Array(verts * 3)
    const uv = new Float32Array(verts * 2)
    const idx: number[] = []
    let v = 0
    for (const s of this.segs)
      for (let c = 0; c < BREAK.crests; c++) {
        for (let i = 0; i < s.length; i++) {
          nrm[(v + i * 2) * 3 + 1] = 1
          nrm[(v + i * 2 + 1) * 3 + 1] = 1
          if (i > 0) {
            const a = v + (i - 1) * 2
            idx.push(a, a + 1, a + 3, a, a + 3, a + 2)
          }
        }
        v += s.length * 2
      }
    this.geo = new Geometry(pos, nrm, new Uint16Array(idx), uv)
    // буферы — те, что держит сетка (если конструктор их скопировал, правим копию)
    this.pos = this.geo.vertices
    this.uv = this.geo.uv
    // вершины — до создания меша: сетка из одних нулей (пустые границы) роняет desktop-хост в setMesh
    this.place(0, 0)
    this.mat = Material.unlit({ color: BREAK.color + "00", map: surfTexture(), transparent: true, depthWrite: false, doubleSided: true })
    this.mesh = Mesh.from(this.geo, { name: "breakers", material: this.mat, castShadows: false })
    this.mesh.culling = false
    this.scene.add(this.mesh)
    console.log(`[evt] breakers segs=${this.segs.length} pts=${pts}`)
  }

  update(): void {
    const t = waveTime()
    const k = Math.floor(t * BREAK.hz)
    if (k === this.tick) return
    this.tick = k
    const dawn = phase.value === "dawn"
    const wind = dawn ? 0 : clamp01(weather.value.wind)
    const a = Math.round(lerp(BREAK.alpha, wind) * (dawn ? BREAK.dawn : 1))
    if (a !== this.alphaKey) {
      this.alphaKey = a
      this.mat.color = BREAK.color + Math.min(255, a).toString(16).padStart(2, "0")
    }
    this.place(t, wind)
    this.mesh.setGeometry(this.geo)
  }

  private place(t: number, wind: number): void {
    const B = BREAK
    const f = waveFrame(t, wind, this.wf)
    const period = lerp(B.period, wind)
    const reach = lerp(B.reach, wind)
    const foam = lerp(B.foam, wind)
    const lift = B.lift + B.liftAmp * f.amp
    const P = this.pos
    const U = this.uv
    let v = 0
    this.segs.forEach((seg, si) => {
      for (let c = 0; c < B.crests; c++) {
        for (const p of seg) {
          // фаза жизни гребня: общий бег + опоздание вдоль берега по шуму
          const raw = t / period + c / B.crests + B.lag * noise(p.arc / B.lagStep, si * 7 + 1)
          const cyc = Math.floor(raw)
          const s = raw - cyc
          // рваность: у каждого наката свой шум вдоль берега; на концах жизни — ноль (без скачка)
          const j = (noise(p.arc / B.jitterStep, si * 31 + cyc * 3 + c) - 0.5) * 2 * B.jitter * Math.sin(Math.PI * s)
          // передний край: к урезу — быстро до обрушения, пена докатывается медленнее
          const d = reach * Math.pow(1 - s, 1.25)
          const w = (B.line + (foam - B.line) * smooth(0.55, 0.95, s)) * p.end
          const xi = p.x + p.nx * d
          const zi = p.z + p.nz * d
          const xo = xi + p.nx * w
          const zo = zi + p.nz * w
          P[v * 3] = xi
          P[v * 3 + 1] = waveY(xi, zi, f) + lift
          P[v * 3 + 2] = zi
          P[v * 3 + 3] = xo
          P[v * 3 + 4] = waveY(xo, zo, f) + lift
          P[v * 3 + 5] = zo
          const us = Math.max(0.004, Math.min(0.996, s + j))
          // поперёк: v = a (0 — передний край к берегу, 1 — к морю), см. `surfTexture`; рваный край —
          // окно поперёк сдвинуто по шуму (у каждого наката свой), пена то тоньше, то шире
          const r1 = (noise(p.arc / B.ragStep, si * 13 + cyc * 5 + c * 2) - 0.5) * 2 * B.rag
          const r2 = (noise(p.arc / B.ragStep + 9.3, si * 17 + cyc * 7 + c * 3) - 0.5) * 2 * B.rag
          U[v * 2] = us
          U[v * 2 + 1] = PAD + (1 - 2 * PAD) * r1
          U[v * 2 + 2] = us
          U[v * 2 + 3] = 1 - PAD + (1 - 2 * PAD) * r2
          v += 2
        }
      }
    })
  }
}
