// Хранение между запусками: только сид тропы и позиция героя на ней (метры) — «один сид — та же
// тропа где угодно; храним только сид и километраж». Один ключ `localStorage`, JSON:
//   "trail.save" = {"v":1,"seed":<целое 1…2^31−2>,"d":<метры ≥ 0>}
// Читается один раз при загрузке модуля `core/state` (до того, как сцена построит тропу и героя);
// пишет `core/game.ts` — при «Закончить», старте сессии, привале, паузе приложения и раз в 5 с.
// Повреждённые или отсутствующие данные — не падаем: новый сид, путь с нуля.
// Логи для тестов: `[evt] load seed=… d=…` (`new` — сид создан сейчас), `[evt] save d=…`.
import { evt } from "./events"

const KEY = "trail.save"
const VERSION = 1
const SEED_MAX = 2147483646 // 2^31 − 2: удобно для LCG-генераторов тропы

export type Save = { seed: number; d: number }

const validSeed = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= SEED_MAX
const validDistance = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0

const newSeed = (): number => 1 + Math.floor(Math.random() * SEED_MAX)

const read = (): string | null => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

const write = (s: Save): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, seed: s.seed, d: Math.round(s.d * 100) / 100 }))
  } catch (e) {
    console.log("[save] write failed: " + String(e))
  }
}

/** Прочитать сохранение. Нет / битое → новый сид (сразу записан), путь 0. Битый только путь → сид тот же. */
export const loadSave = (): Save => {
  const raw = read()
  let parsed: unknown = null
  if (raw !== null) {
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = null
    }
  }
  const obj = (parsed && typeof parsed === "object" ? parsed : {}) as { seed?: unknown; d?: unknown }
  if (validSeed(obj.seed)) {
    const d = validDistance(obj.d) ? obj.d : 0
    if (d !== obj.d) console.log("[save] bad distance, reset to 0")
    evt("load", `seed=${obj.seed}`, `d=${d.toFixed(2)}`)
    return { seed: obj.seed, d }
  }
  if (raw !== null) console.log("[save] unreadable save, starting a new trail")
  const fresh = { seed: newSeed(), d: 0 }
  write(fresh)
  evt("load", `seed=${fresh.seed}`, "d=0.00", "new")
  return fresh
}

/** Записать позицию на тропе. Пишет только `core/game.ts`. */
export const writeSave = (s: Save): void => {
  write(s)
  evt("save", `d=${s.d.toFixed(2)}`)
}
