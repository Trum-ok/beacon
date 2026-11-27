// Вступление (#66): проезд камеры от залива к маяку и внутрь фонарной комнаты, `phase` = `intro` →
// `start`. Камера летит по сплайну через ключевые точки (`PATH`) и садится ровно на неподвижный план
// ночи `CAMERA` (`world.ts`). Ведёт проезд `Timeline` со свободным значением 0…1 (`tl.animate`) — такие
// треки играют на всех хостах, в headless тоже, поэтому тест видит тот же проезд кадр в кадр.
// Касание пропускает (`ui/start.ts` → `endIntro("skip")`): проезд обрывается, камера встаёт на план.
// На повторе («Ещё ночь») `phase` из `dawn` сразу уходит в `night` — проезда нет.
import { evt } from "../core/events"
import { endIntro } from "../core/night"
import { phase } from "../core/state"
import { fly, shore, type Key, type Shore } from "./shore"
import { CAMERA, setFov } from "./world"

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

/** Ход по времени: плавный разгон и долгое мягкое торможение к плану. */
const ease = (k: number): number => (k < 0.3 ? (k * k) / 0.6 : 1 - (Math.pow(1 - k, 2) * 0.7) / 0.49)

/** Проезд камеры на `phase` = `intro`; касание пропускает. Подключает `src/boot.ts` после `Clock`. */
export class Intro extends System<"intro"> {
  private tl: Animation | null = null
  private shore!: Shore
  private done = false
  private warmed = false

  protected onAttach(): void {
    this.shore = shore(this.scene)
    this.shore.show(true)
    this.shore.follow(PATH[0].at)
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
    this.shore.follow(fly(this.scene.camera, PATH, k))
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
  }
}
