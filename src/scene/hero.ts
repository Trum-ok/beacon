// Герой. Заглушка: капсула идёт по тропе, на привале «садится» (сплющивается).
// Модель, анимации, шаг по земле, путь к костру — #17. Контракт: Hero пишет `distance`,
// отдаёт `position` / `heading` камере, реагирует на `bus` "mode".
import { clock } from "../core/clock"
import { bus, evt, type Mode } from "../core/events"
import { Game } from "../core/game"
import { distance, mode } from "../core/state"
import { trailDirection, trailPoint } from "./trail"

/** Скорость шага, м/с игрового времени (≈ 5 км/ч — пешком). */
export const WALK_SPEED = 1.4

const HEIGHT = 1.4 // м, капсула
const RADIUS = 0.3

export class Hero extends System<"hero"> {
  static after = [Game]
  private body!: Mesh
  private unsubscribe?: () => void

  onAttach(): void {
    this.body = Mesh.capsule({
      name: "hero",
      radius: RADIUS,
      length: HEIGHT - 2 * RADIUS,
      material: Material.lit({ color: "#e8774a" }),
      castShadows: true,
    })
    this.scene.add(this.body)
    this.unsubscribe = bus.on("mode", (to) => this.onMode(to))
    this.place()
  }

  onDetach(): void { this.unsubscribe?.() }

  /** Где герой сейчас (у ног), мировые координаты. */
  get position(): Vec3 { return trailPoint(distance.value) }

  /** Куда смотрит герой — направление тропы. */
  get heading(): Vec3 { return trailDirection(distance.value) }

  update(): void {
    if (mode.value === "walk") distance.value += WALK_SPEED * clock.dt
    this.place()
  }

  private onMode(to: Mode): void {
    if (to === "camp") evt("hero", "sit")
    if (to === "walk") evt("hero", "walk")
  }

  private place(): void {
    const p = this.position
    const sitting = mode.value === "camp"
    const k = sitting ? 0.6 : 1
    this.body.scale = [1, k, 1]
    this.body.position = [p.x, p.y + (HEIGHT / 2) * k, p.z]
  }
}
