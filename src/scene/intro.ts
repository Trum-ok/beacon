// Вступление (#66): проезд камеры от залива к маяку и внутрь фонарной комнаты, `phase` = `intro` →
// `start`. Камера летит по сплайну через ключевые точки (`PATH`) и садится ровно на неподвижный план
// ночи `CAMERA` (`world.ts`). Ведёт проезд `Timeline` со свободным значением 0…1 (`tl.animate`) — такие
// треки играют на всех хостах, в headless тоже, поэтому тест видит тот же проезд кадр в кадр.
// Касание пропускает (`ui/start.ts` → `endIntro("skip")`): проезд обрывается, камера встаёт на план.
// На повторе («Ещё ночь») `phase` из `dawn` сразу уходит в `night` — проезда нет.
import { LAMP } from "../core/controls"
import { evt } from "../core/events"
import { endIntro } from "../core/night"
import { phase } from "../core/state"
import { ATMOS, CAMERA, hex, showLantern } from "./world"

type V3 = [number, number, number]

/** Длина проезда, мс. */
const DURATION = 4400

/** Ключевые точки: где камера и куда смотрит. Залив перед маяком (−z), за маяком — мыс (`HEADLAND`).
 *  Последняя точка — неподвижный план ночи `CAMERA`. */
const PATH: { at: V3; look: V3; fov: number }[] = [
  { at: [-20, 4, -60], look: [0, 12, 0], fov: 40 }, // с воды: маяк вдали, луч над заливом
  { at: [-26, 9, -26], look: [0, 13, 0], fov: 42 }, // заходим сбоку
  { at: [-17, 17, 4], look: [0, 15, 0], fov: 46 }, // у фонарной комнаты, сбоку-сзади
  { at: [-4, 17, 6], look: [0, 12, -16], fov: 54 }, // за стеклом, разворот к заливу
  { at: CAMERA.at, look: CAMERA.lookAt, fov: CAMERA.fov }, // в фонарной комнате — план ночи
]

/** Башня маяка снаружи (`lighthouse.glb`, 1.48×4.26×1.48 м): масштаб и основание; фонарная комната
 *  модели — вокруг `LAMP`. Видна только на проезде — изнутри её стены закрыли бы залив. */
const TOWER = { scale: 6, y: -5.2, hideWithin: 4 }

/** Рама и стекло фонарной комнаты (`world.ts`) видны, только когда камера ближе — уже внутри башни. */
const LANTERN_WITHIN = 3

/** Подложка воды на проезде: сетка волны (`weather.ts`) — трапеция под план ночи (z < −2), а камера
 *  проезда смотрит и вбок, и за маяк. Плоская, чуть ниже зыби, цвета тихой воды; ночью скрыта. */
const SEA = { at: [0, -0.15, -100] as V3, size: 1800 }

/** Мыс под маяком — тёмный камень, чтобы за башней была земля, а не пустота. Только на проезде. */
const HEADLAND = { at: [0, -2, 10] as V3, scale: [26, 7, 22] as V3, color: "#2c3550" }

/** Catmull-Rom по четырём точкам, t ∈ 0…1 между p1 и p2. */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

/** Точка сплайна по ключам `pick(i)` при k ∈ 0…1 (концы — без перелёта). */
const along = (pick: (i: number) => V3, n: number, k: number): V3 => {
  const s = Math.max(0, Math.min(1, k)) * (n - 1)
  const i = Math.min(n - 2, Math.floor(s))
  const t = s - i
  const p = (j: number): V3 => pick(Math.max(0, Math.min(n - 1, j)))
  const a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2)
  return [cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t), cr(a[2], b[2], c[2], d[2], t)]
}

/** Ход по времени: плавный разгон и долгое мягкое торможение к плану. */
const ease = (k: number): number => (k < 0.3 ? (k * k) / 0.6 : 1 - (Math.pow(1 - k, 2) * 0.7) / 0.49)

/** Проезд камеры на `phase` = `intro`; касание пропускает. Подключает `src/boot.ts` после `Clock`. */
export class Intro extends System<"intro"> {
  private tl: Animation | null = null
  private tower: Model | null = null
  private headland!: Mesh
  private sea!: Mesh
  private done = false

  protected onAttach(): void {
    this.headland = Mesh.sphere({
      name: "intro-headland",
      radius: 1,
      position: HEADLAND.at,
      scale: HEADLAND.scale,
      material: Material.lit({ color: HEADLAND.color, roughness: 1 }),
      castShadows: false,
    })
    this.sea = Mesh.plane({
      name: "intro-sea",
      normal: [0, 1, 0],
      position: SEA.at,
      scale: [SEA.size, 1, SEA.size],
      material: Material.lit({ color: hex(ATMOS.calm.water), roughness: 0.38 }),
      castShadows: false,
    })
    this.scene.add(this.sea, this.headland)
    showLantern(false)
    void Model.load(asset("../../assets/models/lighthouse.glb")).then((m) => {
      if (this.done) return
      m.name = "intro-tower"
      m.position = [LAMP.x, TOWER.y, LAMP.z]
      m.scale = [TOWER.scale, TOWER.scale, TOWER.scale]
      this.tower = m
      this.scene.add(m)
    })
  }

  update(): void {
    if (this.done) return
    if (phase.value !== "intro") return this.finish()
    if (this.tl) return
    this.pose(0)
    this.tl = Timeline()
      .animate({ from: 0, to: 1, duration: DURATION, easing: "linear", onUpdate: (k: number) => this.pose(ease(k)) })
      .call(DURATION, () => endIntro("end"))
      .play()
    evt("intro", "play", "ms=" + DURATION)
  }

  /** Камера на пути: k = 0 — над заливом, 1 — план ночи. */
  private pose(k: number): void {
    if (this.done) return
    const cam = this.scene.camera
    const at = along((i) => PATH[i].at, PATH.length, k)
    cam.position = at
    cam.lookAt(along((i) => PATH[i].look, PATH.length, k))
    const s = Math.max(0, Math.min(1, k)) * (PATH.length - 1)
    const i = Math.min(PATH.length - 2, Math.floor(s))
    cam.setProjection({ fov: PATH[i].fov + (PATH[i + 1].fov - PATH[i].fov) * (s - i) })
    // внутри фонарной комнаты стены модели закрыли бы залив — дальше только рама `world.ts`
    const d = Math.hypot(at[0] - LAMP.x, at[2] - LAMP.z)
    if (this.tower) this.tower.visible = d > TOWER.hideWithin
    showLantern(d < LANTERN_WITHIN)
  }

  /** Проезд кончился или пропущен: камера ровно на плане ночи, декорации проезда убраны. */
  private finish(): void {
    this.done = true
    this.tl?.cancel()
    const cam = this.scene.camera
    cam.position = CAMERA.at
    cam.lookAt(CAMERA.lookAt)
    cam.setProjection({ fov: CAMERA.fov })
    if (this.tower) this.tower.visible = false
    this.headland.visible = false
    this.sea.visible = false
    showLantern(true)
  }
}
