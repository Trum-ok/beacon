// Судовой журнал корабля для записки на рассвете (#131): что с ним было за ночь и когда — из настоящих
// событий шины (`ship`, `warn`, `reply`) со временем `nightTime` и этапом `stage`. Ядро не трогает:
// подписывается сам (из `ui/dawn.ts`), сбрасывается на `night`. Время ночи переводится в часы на
// циферблате (`clockOf`): ночь от старта до рассвета (`STAGES`) — 22:40…04:40.
import { bus } from "../core/events"
import type { Stage } from "../core/events"
import type { ShipState } from "../core/report"
import { STAGES } from "../core/night"
import { fleet, nightTime, stage } from "../core/state"

/** Что случилось с кораблём: `enter` — появился у горизонта, `lit` / `lost` — луч нашёл / потерял,
 *  `warn` — гудел у камней, `reply` — ему ответили вспышкой, `docked` / `wrecked` — исход. */
export type LogKind = "enter" | "lit" | "lost" | "warn" | "reply" | "docked" | "wrecked"
export type LogEntry = { t: number; kind: LogKind; stage: Stage }

/** Часы на циферблате: начало ночи и минут на секунду ночи (старт…рассвет → 6 ч, рассвет в 04:40). */
const DAWN_AT = STAGES.find((r) => r.stage === "dawn")?.from ?? 120
const CLOCK_FROM = 22 * 60 + 40
const CLOCK_PER_S = 360 / DAWN_AT

/** «0:24», «23:05» — время ночи `t` (с) на часах смотрителя; `pad` — с ведущим нулём («04:40»). */
export { DAWN_AT }
export const clockOf = (t: number, pad = false): string => {
  const m = Math.round(CLOCK_FROM + Math.max(0, t) * CLOCK_PER_S) % (24 * 60)
  const h = Math.floor(m / 60)
  const mm = String(m % 60).padStart(2, "0")
  return `${pad ? String(h).padStart(2, "0") : h}:${mm}`
}

/** Журналы ночи по id корабля. */
const logs = new Map<number, LogEntry[]>()

const push = (id: number, kind: LogKind): void => {
  const list = logs.get(id) ?? []
  list.push({ t: nightTime.value, kind, stage: stage.value })
  logs.set(id, list)
}

/** Подписка на шину. Вызывает `mountDawn` один раз. */
export const installShipLog = (): void => {
  bus.on("night", () => logs.clear())
  bus.on("ship", (id: number, state: ShipState, prev: ShipState | null) => {
    if (prev === null) push(id, "enter")
    else if (state === "lit" || state === "lost" || state === "docked" || state === "wrecked") push(id, state)
  })
  bus.on("warn", (id: number) => push(id, "warn"))
  bus.on("reply", (id: number | null) => {
    if (id !== null) push(id, "reply")
  })
}

/** Журнал корабля по имени (имена в ночи уникальны), пустой — если событий не было. */
export const shipLog = (name: string): LogEntry[] => {
  const s = fleet.value.find((x) => x.name === name)
  return s ? logs.get(s.id) ?? [] : []
}
