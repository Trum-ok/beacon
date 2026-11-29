// Сигнальная ракета крушения (#131): с места удара о скалу взлетает оранжевая ракета пунктирным следом,
// рассыпается звездой, светит ~3 с и гаснет. Видна из любого угла залива — размер держится в пикселях
// экрана, верхушка не уходит за верх кадра. Время — по часам ночи (`nightTime`): на покадровом рендере
// ролика не проскакивает, в паузе стоит. Где звезда на экране — `flareMark` (подпись — `ui/flare.ts`).
import { bus } from "../core/events"
import { nightTime } from "../core/state"
import { lastWreck, Ships } from "./ships"
import { lensFlare } from "./world"

/** Тайминги, с часов ночи от удара: взлёт, звезда раскрывается, держится, гаснет; след тает после взлёта. */
const T = { rise: 0.9, pop: 0.25, hold: 3.0, fade: 0.6, trail: 1.4 }
/** Размеры на экране, px (по высоте кадра 390): звезда, голова ракеты, точка следа. */
const PX = { star: 84, head: 20, dot: 10 }
/** Верхушка: хочется `apex` м над водой, но на экране не выше `topPx` от верха кадра (там подпись). */
const RISE = { apex: 13, min: 4, topPx: 64, drift: 1.2 }
/** Точек в пунктирном следе. */
const DOTS = 10
/** Свет звезды: оранжевый точечный, вспышка и тихое горение. */
const LIGHT = { peak: 500000, glow: 140000, range: 28 }
const ORANGE = "#ff7a36"
/** Горячее ядро звезды и головы: HDR-свечение (линейное) на пике — выше порога `lensFlare` (~10), даёт
 *  ореол bloom и лёгкие «призраки»; `px` — размер на экране, ступеней силы `steps`. */
const CORE = { color: [1, 0.62, 0.32] as [number, number, number], peak: 36, head: 14, px: 9, headPx: 6, steps: 20 }

/** Где звезда на экране (logical px) и прозрачность подписи 0…1 (ступенями по 0,05); `null` — нет ракеты. */
export type FlareMark = { id: number; x: number; y: number; k: number }
export const flareMark = signal<FlareMark | null>(null)

/** Звезда: горячее белое ядро, оранжевый ореол и 8 лучей (длинные и короткие через один). */
const starTexture = (): Texture => {
  const N = 128
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) / N - 0.5) * 2
      const v = ((j + 0.5) / N - 0.5) * 2
      const d = Math.hypot(u, v)
      const a = Math.atan2(v, u)
      const core = Math.exp(-Math.pow(d / 0.14, 2))
      const halo = 0.9 * Math.exp(-Math.pow(d / 0.3, 2))
      // лучи: узкие по углу, длинные (до края) и короткие через один
      let ray = 0
      for (let r = 0; r < 8; r++) {
        const da = Math.abs(Math.atan2(Math.sin(a - (r * Math.PI) / 4), Math.cos(a - (r * Math.PI) / 4)))
        const len = r % 2 ? 0.62 : 0.95
        const w = 0.07 / Math.max(0.15, d)
        if (d < len) ray = Math.max(ray, Math.exp(-Math.pow(da / w, 2)) * (1 - d / len))
      }
      const hot = core / Math.max(1e-3, core + halo + ray)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = Math.round(122 + 133 * hot)
      px[k + 2] = Math.round(54 + 190 * hot)
      px[k + 3] = d >= 1 ? 0 : Math.round(255 * Math.min(1, core + halo + 0.95 * ray))
    }
  return Texture.fromPixels(N, N, px)
}

/** Огонёк — голова ракеты и точки следа: белое ядро, оранжевый край. */
const dotTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const d = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      const core = Math.exp(-Math.pow(d / 0.35, 2))
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = Math.round(122 + 120 * core)
      px[k + 2] = Math.round(54 + 150 * core)
      px[k + 3] = d >= 1 ? 0 : Math.round(255 * Math.min(1, 1.3 * Math.exp(-Math.pow(d / 0.6, 2))) * (1 - d * d))
    }
  return Texture.fromPixels(N, N, px)
}

/** Последний записанный байт прозрачности материала — тот же не пишем. */
const seen = new Map<Material, number>()
const fade = (m: Material, a: number): void => {
  const q = Math.max(0, Math.min(255, Math.round(255 * a)))
  if (seen.get(m) === q) return
  seen.set(m, q)
  m.color = "#ffffff" + q.toString(16).padStart(2, "0")
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))

/** Ракета на крушение `ship … wrecked`: один комплект узлов на ночь (новое крушение перезапускает его).
 *  Подключает `src/boot.ts` после `Ships`. */
export class Flare extends System<"flare"> {
  static after = [Ships]
  private star!: Mesh
  private head!: Mesh
  private dots: Mesh[] = []
  private light!: Light
  /** HDR-ядро (под bloom и `lensFlare`) и последняя записанная ступень его силы. */
  private core!: Mesh
  private coreKey = -1
  private nodes: Node[] = []
  /** Начало (часы ночи), id корабля и точки пути: старт у скалы, верхушка. */
  private at = -1
  private id = 0
  private x0 = 0
  private z0 = 0
  private x1 = 0
  private y1 = 0
  /** Метры на пиксель экрана у звезды (по высоте кадра) — от расстояния до камеры. */
  private mpp = 0.05

  protected onAttach(): void {
    const mat = (map: Texture): Material =>
      Material.unlit({ color: "#ffffff00", map, transparent: true, doubleSided: true, depthWrite: false })
    const dotTex = dotTexture()
    this.star = Mesh.plane({ name: "flare-star", normal: [0, 0, 1], material: mat(starTexture()), castShadows: false })
    this.head = Mesh.plane({ name: "flare-head", normal: [0, 0, 1], material: mat(dotTex), castShadows: false })
    for (let i = 0; i < DOTS; i++)
      this.dots.push(Mesh.plane({ name: "flare-trail", normal: [0, 0, 1], material: mat(dotTex), castShadows: false }))
    this.light = Light.point({ color: ORANGE, intensity: 0, range: LIGHT.range })
    this.light.name = "flare-light"
    this.core = Mesh.sphere({
      name: "flare-core",
      radius: 0.5,
      material: Material.lit({ color: "#000000", roughness: 1, emissive: CORE.color }),
      castShadows: false,
    })
    this.nodes = [this.star, this.head, ...this.dots, this.light, this.core]
    for (const n of this.nodes) {
      n.visible = false
      this.scene.add(n)
    }
    bus.on("ship", (id, state) => {
      if (state === "wrecked") this.launch(id)
    })
    bus.on("night", () => this.stop())
  }

  private stop(): void {
    this.at = -1
    for (const n of this.nodes) n.visible = false
    this.light.intensity = 0
    lensFlare(this.scene, "rocket", false)
    if (flareMark.value) flareMark.value = null
  }

  /** Мир → экран (logical px) через линзу камеры; `null`, если кадр ещё без размера. */
  private lens(): { L: ArrayLike<number>; w: number; h: number } | null {
    const cam = this.scene.camera
    const [w, h] = cam.displaySize
    if (!(w > 0 && h > 0)) return null
    const L = Mat4.perspective((cam.fov * Math.PI) / 180, w / h, cam.near, cam.far).mul(cam.worldMatrix.invert()).m
    return { L, w, h }
  }

  private launch(id: number): void {
    this.id = id
    this.at = nightTime.value
    this.x0 = lastWreck.x
    this.z0 = lastWreck.z
    // сносит чуть в сторону от середины залива — дуга, а не столб
    this.x1 = this.x0 + (this.x0 >= 0 ? RISE.drift : -RISE.drift)
    const cam = this.scene.camera
    const c = cam.worldPosition
    const dist = Math.hypot(this.x1 - c.x, RISE.apex - c.y, this.z0 - c.z)
    const lens = this.lens()
    const h = lens ? lens.h : 390
    this.mpp = (dist * 2 * Math.tan((cam.fov * Math.PI) / 360)) / h
    // верхушка — не выше `topPx` от верха кадра: дальняя ракета иначе ушла бы за край
    let y = RISE.apex
    if (lens) {
      const L = lens.L
      const sy = (yy: number): number => {
        const w = L[3] * this.x1 + L[7] * yy + L[11] * this.z0 + L[15] || 1
        return ((1 - (L[1] * this.x1 + L[5] * yy + L[9] * this.z0 + L[13]) / w) / 2) * h
      }
      while (y > RISE.min && sy(y) < RISE.topPx) y -= 0.25
    }
    this.y1 = y
    for (const n of this.nodes) n.visible = false
  }

  /** Точка пути по доле взлёта `s` 0…1: тормозит к верхушке, снос растёт к концу. */
  private path(s: number): [number, number, number] {
    const e = 1 - (1 - s) * (1 - s)
    return [this.x0 + (this.x1 - this.x0) * s * s, 1 + (this.y1 - 1) * e, this.z0]
  }

  private place(m: Mesh, p: [number, number, number], px: number, cam: [number, number, number]): void {
    m.position = p
    m.lookAt(cam, "z")
    const s = px * this.mpp
    m.scale = [s, s, 1]
  }

  /** HDR-ядро в точке `p`, `px` пикселей экрана, сила 0…1 от `CORE.peak` — ступенями (uniform только при перемене). */
  private glow(p: [number, number, number], px: number, a: number, cam: [number, number, number]): void {
    const key = Math.round(clamp01(a) * CORE.steps)
    this.core.visible = key > 0
    if (key === 0) return
    this.place(this.core, p, px, cam)
    if (key !== this.coreKey) {
      this.coreKey = key
      const e = (CORE.peak * key) / CORE.steps
      this.core.material.set("emissive", CORE.color.map((c) => c * e))
    }
  }

  update(): void {
    if (this.at < 0) return
    const t = nightTime.value - this.at
    const end = T.rise + T.pop + T.hold + T.fade
    if (t < 0 || t > end) {
      this.stop()
      return
    }
    const wp = this.scene.camera.worldPosition
    const cam: [number, number, number] = [wp.x, wp.y, wp.z]

    // взлёт: голова и растущий пунктир
    const s = clamp01(t / T.rise)
    this.head.visible = t < T.rise
    if (this.head.visible) {
      this.place(this.head, this.path(s), PX.head, cam)
      fade(this.head.material, 1)
    }
    const trailA = t < T.rise ? 1 : clamp01(1 - (t - T.rise) / T.trail)
    for (let i = 0; i < DOTS; i++) {
      const d = this.dots[i]
      const si = (i + 0.5) / DOTS
      d.visible = trailA > 0 && si < s - 0.04
      if (!d.visible) continue
      this.place(d, this.path(si), PX.dot * (0.7 + 0.5 * si), cam)
      fade(d.material, trailA * (0.6 + 0.4 * si))
    }

    // звезда: раскрывается с перехлёстом, мерцает, гаснет вместе с подписью
    const ts = t - T.rise
    const on = ts >= 0
    this.star.visible = on
    // лёгкий `lensFlare` (`world.ts`) — пока звезда ярко горит
    lensFlare(this.scene, "rocket", on && ts < T.pop + T.hold)
    let k = 0
    if (on) {
      const pop = clamp01(ts / T.pop)
      const grow = pop < 1 ? 0.3 + 0.9 * Math.sin((pop * Math.PI) / 2) * (1 + 0.15 * Math.sin(pop * Math.PI)) : 1
      const out = clamp01((ts - T.pop - T.hold) / T.fade)
      k = Math.min(pop, 1 - out)
      const twinkle = 1 + 0.06 * Math.sin(ts * 17) * (1 - out)
      this.place(this.star, this.path(1), PX.star * grow * twinkle * (1 - 0.35 * out), cam)
      fade(this.star.material, k)
      this.light.visible = true
      this.light.position = this.path(1)
      const flash = Math.exp(-ts * 3)
      this.light.intensity = (LIGHT.glow + (LIGHT.peak - LIGHT.glow) * flash) * (1 - out)
      // ядро: вспышка раскрытия и ровное горение, гаснет со звездой
      this.glow(this.path(1), CORE.px * grow, k * (0.55 + 0.45 * flash), cam)
    } else {
      this.light.visible = false
      // взлёт: ядро на голове ракеты, тусклее звезды
      if (this.head.visible) this.glow(this.path(s), CORE.headPx, CORE.head / CORE.peak, cam)
      else this.core.visible = false
    }

    // подпись: экранная точка звезды, только при перемене
    const lens = on ? this.lens() : null
    if (!lens) {
      if (flareMark.value) flareMark.value = null
      return
    }
    const [px, py, pz] = this.path(1)
    const L = lens.L
    const w = L[3] * px + L[7] * py + L[11] * pz + L[15] || 1
    const x = Math.round(((L[0] * px + L[4] * py + L[8] * pz + L[12]) / w + 1) / 2 * lens.w)
    const y = Math.round(((1 - (L[1] * px + L[5] * py + L[9] * pz + L[13]) / w) / 2) * lens.h)
    const kq = Math.round(k * 20) / 20
    const m = flareMark.value
    if (!m || m.x !== x || m.y !== y || m.k !== kq || m.id !== this.id) flareMark.value = { id: this.id, x, y, k: kq }
  }
}
