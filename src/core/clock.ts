// Игровые часы с множителем ускорения (×1; для показа — быстрее).
// Не Time.scale: тот ускоряет и анимации/физику/частицы, а ускорять нужно только игровое время.
// Тикает system `Clock` — первой в кадре (`src/boot.ts`); остальные читают `clock.dt` / `clock.now`
// в своём update (system с `static after = [Clock]`).
import { evt } from "./events"

/** Множитель ускорения. Пишет `setSpeed`. */
export const speed = signal(1)

let dt = 0
let now = 0

export const clock = {
  /** Игровые секунды этого кадра = Time.dt × speed. */
  get dt(): number { return dt },
  /** Игровые секунды с последнего `reset`. */
  get now(): number { return now },
  /** Только для system `Clock`. */
  tick(realDt: number): void {
    dt = realDt * speed.value
    now += dt
  },
  /** Новый отсчёт. */
  reset(): void { dt = 0; now = 0 },
}

export const setSpeed = (x: number): void => {
  if (speed.value === x) return
  speed.value = x
  evt("speed", "x" + x)
}

/** Тикает `clock` раньше всех в кадре. Подключает `src/boot.ts` первой. */
export class Clock extends System<"clock"> {
  update(realDt: number): void {
    clock.tick(realDt)
  }
}
