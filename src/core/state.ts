// Общее состояние сессии — signal'ы, которые читают все области.
// Кто пишет — указано у каждого; остальные только читают.
import { bus, evt, type Mode } from "./events"
import { loadSave } from "./save"

/** Сохранение прошлых запусков (`core/save.ts`) — читается раз, до сцены. */
const saved = loadSave()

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

/** Позиция героя на тропе, метры от её начала = «всего пройдено вместе». Пишет герой
 *  (`scene/hero.ts`); по ней строятся тропа и камера. Между запусками сохраняется (`core/save.ts`),
 *  `Game.reset` её НЕ обнуляет: следующая сессия начинается с того же места. */
export const distance = signal(saved.d)

/** `distance` в момент старта сессии. Пишет `Game.begin`. */
export const sessionStart = signal(saved.d)

/** Пройдено за эту сессию, метры (HUD). */
export const sessionDistance = computed(() => Math.max(0, distance.value - sessionStart.value))

/** «Над чем работаю» из онбординга, может быть пустым. Пишет `Game.begin`. */
export const task = signal("")

/** Сид тропы: один сид — та же тропа где угодно. Создаётся при первом запуске и хранится
 *  (`core/save.ts`); в рантайме не меняется. */
export const seed = signal(saved.seed)

/** Биом, в котором сейчас герой: id из `scene/biome.ts` ("beach" | "jungle" | "meadow"). Пишет
 *  только сцена (#37); ui и ai читают (итог сессии, журнал). */
export const biome = signal("beach")

/** Биомы этой сессии по порядку, без повторов (итог и журнал). Пишет только `core/game.ts`. */
export const sessionBiomes = signal<string[]>([])

/** Осмотр на привале (#38): смещение взгляда от плана, градусы. Пишет только `device/` (наклон
 *  или свайп), читает камера; вне привала — 0. */
export const look = signal({ yaw: 0, pitch: 0 })

/** Пределы осмотра, градусы: дальше камера привала не облетает (и `device/` не накручивает). Камера
 *  облетает героя с костром, а не крутит взгляд на месте, — они остаются в кадре при любом наклоне. */
/** Макушка героя на экране (логические px, от левого верхнего угла) — для пузыря мысли: он висит над
 *  героем, а не над экраном. Пишет `scene/camera.ts` вне хода (на ходу пузыря нет); `null` — за кадром. */
export const heroHead = signal<{ x: number; y: number } | null>(null)

export const LOOK_LIMIT = { yaw: 20, pitch: 10 }

/** Попадает ли касание (экранные координаты сцены) в костёр (#38). Ставит `scene/camp.ts`, спрашивает
 *  `device/touch.ts`: тап по огню — ветка, мимо — «положил». Без горящего костра — false. */
export const fireHit: { test: (x: number, y: number) => boolean } = { test: () => false }
