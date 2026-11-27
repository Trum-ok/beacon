// Стекло фонарной (#90): дождь заливает (`glass` 0 → 1 по `weather.rain`, `GLASS`), луч рассеивается —
// `beamRadius(lamp, glass)` уже съедает радиус «в луче»; мах пальцем (`wipe`) протирает. Единственный
// писатель signal'а `glass`; шлёт `glass` `wet` / `clear`.
// Шаг 0 (#88) — заглушка: стекло чистое, ночь сбрасывает в 0. Картинку и заливку делает #90.
import { Clock } from "../core/clock"
import { bus } from "../core/events"
import { glass } from "../core/state"

export class Glass extends System<"glass"> {
  static after = [Clock]
  onAttach(): void {
    bus.on("night", () => {
      glass.value = 0
    })
  }
  update(): void {}
}
