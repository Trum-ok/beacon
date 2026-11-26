// Игровые часы сессии с множителем ускорения (×1; для показа ×10–×60).
// Не Time.scale: тот ускоряет и анимации/физику/частицы, а нам нужно ускорить только путь.
// Тикает `Game.update` раньше всех; герой и HUD читают `clock.dt` / `clock.now` в своём update
// (system с `static after = [Game]`).
import { evt } from "./events"

/** Множитель ускорения. Пишет `setSpeed` (кнопка в HUD, #20). */
export const speed = signal(1)

let dt = 0
let now = 0

export const clock = {
  /** Игровые секунды этого кадра = Time.dt × speed. */
  get dt(): number { return dt },
  /** Игровые секунды с начала сессии (идёт и на привале). */
  get now(): number { return now },
  /** Только для `Game.update`. */
  tick(realDt: number): void {
    dt = realDt * speed.value
    now += dt
  },
  /** Новая сессия. */
  reset(): void { dt = 0; now = 0 },
}

export const setSpeed = (x: number): void => {
  if (speed.value === x) return
  speed.value = x
  evt("speed", "x" + x)
}
