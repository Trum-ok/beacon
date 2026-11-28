// Типы итога ночи — общие для клиента и сервера (`ai/*.server.ts` импортирует только этот файл).
// Без SDK-глобалов и без состояния: только типы.

/** Состояние корабля. `waited` — ночь кончилась, а он не дошёл: пережидает шторм, не разбит. */
export type ShipState = "lost" | "lit" | "docked" | "wrecked" | "waited"

/** Тип корабля: рыбацкая лодка, шхуна (`cargo`) и пароходик (`steamer`) — свой ход, курс держит прямо. */
export type ShipKind = "fishing" | "cargo" | "steamer"

/** Корабль ночи — то, что видят HUD, рассвет и ИИ. Пишет только `scene/ships.ts` (через `fleet`). */
export type ShipInfo = {
  id: number
  name: string
  kind: ShipKind
  state: ShipState
  /** Сколько раз терял луч (lit → lost). */
  lostTimes: number
  /** Имя скалы, у которой прошёл вплотную (ближе `SHIP.warnRadius`), — для записки. */
  nearMiss?: string
}

/** Итог ночи для ИИ. Собирает `core/night.ts` на рассвете из `fleet`. */
export type NightReport = {
  seed: number
  ships: {
    name: string
    kind: ShipKind
    outcome: "docked" | "wrecked" | "waited"
    lostTimes: number
    nearMiss?: string
  }[]
}

/** Ответ ИИ (`ai.send<Dawn>`): записки только спасённых и журнал смотрителя. */
export type Dawn = {
  notes: { ship: string; text: string }[]
  log: string
}

/** То, что показывает рассвет: ответ ИИ или фоллбэк. `ai` — ответил ИИ, `fallback` — заранее
 *  написанные варианты с подстановкой имён. */
export type DawnNotes = Dawn & { source: "ai" | "fallback" }
