// Ночь — одна дуга ~3 мин: этапы по таймеру, погода, моменты молний, рассвет и итог.
// Единственный писатель `phase`, `stage`, `nightTime`, `seed`, `weather`, `flash`, `report`, `best`
// (`core/state.ts`). Кораблями не управляет: только читает `fleet` для итога.
//
// КАРКАС: таблица этапов и вход в ночь — контракт; логика дуги — задача «Ночь-дуга» (эпик Must).
import { Clock } from "./clock"
import type { Stage } from "./events"

/** Этапы ночи по порядку: с какой секунды начинается и сколько кораблей на заливе одновременно.
 *  Числа — стартовые (DESIGN.md, «Ночь — одна дуга»), подбираем на плейтесте. */
export const STAGES: { stage: Stage; from: number; ships: number }[] = [
  { stage: "calm", from: 0, ships: 1 },
  { stage: "fog", from: 30, ships: 2 },
  { stage: "rain", from: 60, ships: 2 },
  { stage: "storm", from: 105, ships: 3 },
  { stage: "dawn", from: 160, ships: 0 },
]

/** Длина ночи, с: на этой секунде — рассвет. */
export const NIGHT_LENGTH = 180

/** Начать ночь (первую или повтор) с этим сидом; без сида — новый случайный. Зовут экран старта
 *  (`ui/`) и сценарий ввода (`device/`, сид из сценария). */
export const startNight = (nightSeed?: number): void => {
  void nightSeed
}

/** Ведёт дугу ночи по `clock`. Подключает `src/boot.ts` сразу после `Clock`. */
export class Night extends System<"night"> {
  static after = [Clock]
  update(): void {}
}
