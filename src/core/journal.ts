// Журнал сессий между запусками: простой список записей в своём ключе `localStorage`, рядом с
// `trail.save` (`core/save.ts`), который не трогаем. JSON:
//   "trail.journal" = {"v":1,"entries":[{date, km, biomes, task, title, text}, …]}  — новые в конце.
// Пишет `ai/journal.ts`, когда запись сессии готова (ИИ или заготовка). Битые данные — не падаем:
// журнал начинается заново. Хранится не больше `MAX_ENTRIES` последних записей: весь стор
// переписывается при каждом изменении. Лог для тестов: `[evt] journal saved n=…`.
import { evt } from "./events"

const KEY = "trail.journal"
const VERSION = 1
const MAX_ENTRIES = 200

export type JournalRecord = {
  /** Когда закончили, ISO-строка. */
  date: string
  /** Пройдено за сессию, км (до метра). */
  km: number
  /** Id биомов сессии по порядку ("beach" | "jungle" | "meadow"). */
  biomes: string[]
  /** «Над чем работаю», может быть пустым. */
  task: string
  title: string
  text: string
}

/** Все записи, старые первыми. Нет / битые → пусто. */
export const loadJournal = (): JournalRecord[] => {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const obj = JSON.parse(raw) as { entries?: unknown }
    return Array.isArray(obj.entries) ? (obj.entries as JournalRecord[]) : []
  } catch {
    return []
  }
}

/** Дописать запись сессии. */
export const appendJournal = (rec: JournalRecord): void => {
  const entries = [...loadJournal(), rec].slice(-MAX_ENTRIES)
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, entries }))
    evt("journal", "saved", `n=${entries.length}`)
  } catch (e) {
    console.log("[journal] write failed: " + String(e))
  }
}
