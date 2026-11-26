// Общее состояние сессии — signal'ы, которые читают все области.
// Кто пишет — указано у каждого; остальные только читают.
import { bus, evt, type Mode } from "./events"

/** Откуда пришло «взял / положил»: касание (сейчас) или датчики (#24). */
export type HoldSource = "touch" | "motion"

/** Держит ли человек телефон. Пишет только `setHolding` (источники в `device/`). */
export const holding = signal(false)

/** Единственный вход «взял / положил». Повтор того же значения — ничего не делает. */
export const setHolding = (held: boolean, source: HoldSource): void => {
  if (holding.value === held) return
  holding.value = held
  evt(held ? "pickup" : "putdown", source)
  bus.emit("hold", held)
}

/** Текущий режим — зеркало StateMachine. Пишет только `core/game.ts`. */
export const mode = signal<Mode>("start")

/** Пройдено за сессию, метры. Пишет герой (`scene/hero.ts`); обнуляет `Game.reset`. */
export const distance = signal(0)

/** «Над чем работаю» из онбординга, может быть пустым. Пишет `Game.begin`. */
export const task = signal("")

/** Сид тропы: один сид — та же тропа где угодно. Хранение — позже. */
export const seed = signal(1)
