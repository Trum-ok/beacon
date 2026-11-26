// Общая шина событий: области не знают друг о друге, только об этих событиях.
// SDK не даёт общего Emitter (только у scene/node/aspect свои), поэтому — свой маленький.

/** Режим путешествия = состояние StateMachine (`core/game.ts`). finish — лагерь после
 *  «Закончить» (#31); recap — позже. */
export type Mode = "start" | "walk" | "camp" | "finish"

export type GameEvents = {
  /** Единое событие «взял / положил»: true — взял (привал), false — положил (идёт). */
  hold: (held: boolean) => void
  /** Переход StateMachine; `from` = "" при первом входе. */
  mode: (to: Mode, from: Mode | "") => void
  /** Герой сел у костра (true) / начал вставать (false). Пишет `scene/hero.ts`. */
  sit: (seated: boolean) => void
  /** Мысль героя готова (от ИИ или фоллбэк) — показывает ui. */
  thought: (lines: string[]) => void
  /** Просьба подбросить ветку в костёр (тап по огню на привале, #38). Шлёт `device/touch.ts`, ловит
   *  `scene/camp.ts`; `x` — где коснулись (pt по экрану): ветка вылетает из-под пальца. */
  toss: (x?: number) => void
  /** Запись журнала за сессию готова (от ИИ или заготовка). Шлёт `ai/journal.ts`, показывает ui. */
  journal: (entry: { title: string; text: string }) => void
  /** Ветка упала в огонь — костёр вспыхнул (#38). Шлёт `scene/camp.ts`; звук и вибрация — по нему. */
  flare: () => void
}

type Handlers = { [K in keyof GameEvents]: GameEvents[K][] }
const handlers: Handlers = { hold: [], mode: [], sit: [], thought: [], toss: [], journal: [], flare: [] }

export const bus = {
  on<K extends keyof GameEvents>(name: K, fn: GameEvents[K]): () => void {
    handlers[name].push(fn)
    return () => bus.off(name, fn)
  },
  off<K extends keyof GameEvents>(name: K, fn: GameEvents[K]): void {
    const list = handlers[name] as GameEvents[K][]
    const i = list.indexOf(fn)
    if (i >= 0) list.splice(i, 1)
  },
  emit<K extends keyof GameEvents>(name: K, ...args: Parameters<GameEvents[K]>): void {
    for (const fn of [...handlers[name]]) (fn as (...a: Parameters<GameEvents[K]>) => void)(...args)
  },
}

/** Строка для flow-тестов: `[evt] pickup touch`, `[evt] state walk→camp`. */
export const evt = (...parts: Array<string | number>): void => console.log("[evt] " + parts.join(" "))
