// Игровые часы с множителем ускорения (×1; для показа — быстрее).
// Не Time.scale: тот ускоряет и анимации/физику/частицы, а ускорять нужно только игровое время.
// Тикает system `Clock` — первой в кадре (`src/boot.ts`); остальные читают `clock.dt` / `clock.now`
// в своём update (system с `static after = [Clock]`).
import { evt, setFrame } from "./events"

/** Множитель ускорения. Пишет `setSpeed`. */
export const speed = signal(1)

let dt = 0
let now = 0
let frame = 0
let fixed = 0

export const clock = {
  /** Игровые секунды этого кадра = Time.dt × speed. */
  get dt(): number { return dt },
  /** Игровые секунды с последнего `reset`. */
  get now(): number { return now },
  /** Номер кадра с запуска приложения (не сбрасывается): тот же сид и сценарий ввода → те же
   *  события на тех же кадрах. Пишется в каждую строку `[evt] … f=<кадр>`. */
  get frame(): number { return frame },
  /** Только для system `Clock`. */
  tick(realDt: number): void {
    dt = (fixed > 0 ? fixed : realDt) * speed.value
    now += dt
    frame += 1
    setFrame(frame)
  },
  /** Фиксированный шаг, с (0 — реальный `dt`). Ставит сценарий ввода: ночь не зависит от скорости
   *  хоста, кадр N — всегда та же секунда ночи (тесты, видео). */
  setFixedStep(step: number): void { fixed = step },
  /** Новый отсчёт игрового времени (кадры идут дальше). */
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
