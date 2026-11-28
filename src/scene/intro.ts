// Вступление (#66): проезд камеры от залива к маяку и внутрь фонарной комнаты, `phase` = `intro` →
// `start`. Камера летит по сплайну через ключевые точки (`PATH`) и садится ровно на неподвижный план
// ночи `CAMERA` (`world.ts`). Ведёт проезд `Timeline` со свободным значением 0…1 (`tl.animate`) — такие
// треки играют на всех хостах, в headless тоже, поэтому тест видит тот же проезд кадр в кадр.
// Вход внутрь — через свет фонаря (`FLASH`): у стекла кадр заливает тёплым светом, под ним башня
// снаружи разом сменяется рамой комнаты (камера не проходит сквозь стены модели), свет гаснет на плане.
// Касание пропускает (`ui/start.ts` → `endIntro("skip")`): проезд обрывается, камера встаёт на план.
// На повторе («Ещё ночь») `phase` из `dawn` сразу уходит в `night` — проезда нет.
import { evt } from "../core/events"
import { endIntro } from "../core/night"
import { phase } from "../core/state"
import { fly, shore, type Key, type Shore } from "./shore"
import { CAMERA, hex, setFov, showLantern } from "./world"

/** Длина проезда, мс. */
const DURATION = 4400

/** Ключевые точки: где камера и куда смотрит. Залив перед маяком (−z), за маяком — мыс (`HEADLAND`).
 *  Последняя точка — неподвижный план ночи `CAMERA`. */
const PATH: Key[] = [
  { at: [-20, 4, -60], look: [0, 12, 0], fov: 40 }, // с воды: маяк вдали, луч над заливом
  { at: [-26, 9, -26], look: [0, 13, 0], fov: 42 }, // заходим сбоку
  { at: [-17, 17, 4], look: [0, 15, 0], fov: 46 }, // у фонарной комнаты, сбоку-сзади
  { at: [-4, 17, 6], look: [0, 12, -16], fov: 54 }, // за стеклом, разворот к заливу
  { at: CAMERA.at, look: CAMERA.lookAt, fov: CAMERA.fov }, // в фонарной комнате — план ночи
]

/** Вход через свет фонаря, мс проезда: короткая вспышка — свет растёт (`rise`) у самого стекла, держится,
 *  только пока камера проходит стену модели (~4,4 м от оси, ~2950 мс), и быстро гаснет (`fall`) внутри.
 *  `swap` — где башня сменяется рамой, под полным светом. Цвет — тёплый свет лампы. Длинный хвост
 *  (до 3,8 с) затягивал первый кадр с заливом бежевой дымкой — теперь план ночи открывается синим. */
const FLASH = { rise: [2720, 2920], swap: 3000, fall: [3040, 3260], color: [255, 212, 140], peak: 1 }

/** Ход по времени: плавный разгон и долгое мягкое торможение к плану. */
const ease = (k: number): number => (k < 0.3 ? (k * k) / 0.6 : 1 - (Math.pow(1 - k, 2) * 0.7) / 0.49)

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Сила света входа 0…1 на `ms` проезда. */
const flashAt = (ms: number): number => smooth(FLASH.rise[0], FLASH.rise[1], ms) * (1 - smooth(FLASH.fall[0], FLASH.fall[1], ms))

/** Проезд камеры на `phase` = `intro`; касание пропускает. Подключает `src/boot.ts` после `Clock`. */
export class Intro extends System<"intro"> {
  private tl: Animation | null = null
  private shore!: Shore
  private flash!: Mesh
  private flashQ = -1
  private entered = false
  private done = false
  private warmed = false

  protected onAttach(): void {
    this.shore = shore(this.scene)
    this.shore.show(true)
    this.shore.follow(PATH[0].at, false)
    // свет входа: квад прямо перед камерой, поверх всего (без глубины)
    this.flash = Mesh.plane({
      name: "intro-flash",
      scale: 4,
      material: Material.unlit({ color: "#00000000", transparent: true, depthTest: false, depthWrite: false, doubleSided: true }),
      castShadows: false,
      receiveShadows: false,
    })
    this.scene.add(this.flash)
  }

  update(): void {
    // первый кадр — все системы уже создали материалы (дождь, молния, вуаль, корабли, скалы, гавань):
    // прогрев вариантов шейдеров под проездом, чтобы смена этапа не компилировала их посреди ночи;
    // материалы позже (скалы ночи, модели по загрузке) движок догревает фоном сам
    if (!this.warmed) {
      this.warmed = true
      void this.scene.precompileShaders().then(() => console.log("[scene] shaders precompiled"))
    }
    if (this.done) return
    if (phase.value !== "intro") return this.finish()
    if (this.tl) return
    this.pose(0, 0)
    // первый кадр рисует раму и стекло комнаты (вдали, внутри башни) и квад света — их буферы и
    // текстуры уходят в GPU сейчас, а не в миг входа (был рывок у стекла); со следующего кадра скрыты
    showLantern(true)
    this.light(1 / 255, this.scene.camera)
    this.tl = Timeline()
      .animate({ from: 0, to: 1, duration: DURATION, easing: "linear", onUpdate: (k: number) => this.pose(ease(k), k * DURATION) })
      .call(DURATION, () => endIntro("end"))
      .play()
    evt("intro", "play", "ms=" + DURATION)
  }

  /** Камера на пути: k = 0 — над заливом, 1 — план ночи; `ms` — время проезда (свет входа). */
  private pose(k: number, ms: number): void {
    if (this.done) return
    const cam = this.scene.camera
    const inside = ms >= FLASH.swap
    this.shore.follow(fly(cam, PATH, k), inside)
    if (inside && !this.entered) {
      this.entered = true
      evt("intro", "enter", "ms=" + Math.round(ms))
    }
    this.light(flashAt(ms), cam)
  }

  /** Свет входа силой `a` 0…1 — квад в 0,3 м перед камерой; цвет перекрашиваем, только когда альфа сменилась. */
  private light(a: number, cam: Camera): void {
    const q = Math.round(a * FLASH.peak * 255)
    const on = q > 0
    if (this.flash.visible !== on) this.flash.visible = on
    if (!on) return
    const p = cam.position
    const f = cam.forward
    this.flash.position = [p.x + f.x * 0.3, p.y + f.y * 0.3, p.z + f.z * 0.3]
    this.flash.lookAt([p.x, p.y, p.z], "z")
    if (q !== this.flashQ) {
      this.flashQ = q
      this.flash.material.color = hex(FLASH.color) + q.toString(16).padStart(2, "0")
    }
  }

  /** Проезд кончился или пропущен: камера ровно на плане ночи, берег убран. */
  private finish(): void {
    this.done = true
    this.tl?.cancel()
    const cam = this.scene.camera
    cam.position = CAMERA.at
    cam.lookAt(CAMERA.lookAt)
    setFov(cam, CAMERA.fov)
    this.shore.show(false)
    this.flash.visible = false
  }
}
