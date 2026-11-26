// Мысль героя на привале. ИИ — только в `*.server.ts` через `ai.send<T>` (DESIGN.md → «Роль ИИ»):
// #22 добавляет `ai/thought.server.ts` и зовёт его из `campThought`. Герой никогда не ждёт ИИ:
// любая ошибка → заранее написанная фраза. Показ мысли — ui, по событию `bus` "thought".
import { bus, evt } from "../core/events"
import { distance, task } from "../core/state"

/** Ответ модели (DESIGN.md → «Роль ИИ»). */
export type CampThought = { lines: string[] }

/** Что знает герой на привале — уходит в модель. */
export type CampContext = { km: number; task: string }

/** Заранее написанные мысли: тёплые, короткие, без лозунгов и оценок. */
export const FALLBACK_THOUGHTS: CampThought[] = [
  { lines: ["Хорошо идём.", "Посидим немного."] },
  { lines: ["Ветер пахнет травой."] },
  { lines: ["Костёр сегодня тихий."] },
]

let next = 0
const fallback = (): CampThought => FALLBACK_THOUGHTS[next++ % FALLBACK_THOUGHTS.length]

/** Мысль для привала. Никогда не бросает. Заглушка: только фоллбэк. */
export const campThought = async (_ctx: CampContext): Promise<CampThought> => {
  return fallback()
}

/** Подписка: на начале привала — мысль → `bus` "thought". Когда звать ИИ (не каждый привал) — #22. */
export const wireAi = (): void => {
  bus.on("mode", (to) => {
    if (to !== "camp") return
    campThought({ km: distance.value / 1000, task: task.value }).then((t) => {
      evt("thought", t.lines.length)
      bus.emit("thought", t.lines)
    })
  })
}
