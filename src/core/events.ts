// Общая шина событий: области не знают друг о друге, только об этих событиях.
// SDK не даёт общего Emitter (только у scene/node/aspect свои), поэтому — свой маленький.

/** События игры: имя → сигнатура обработчика. Новое событие — одна строка здесь (с тем, кто шлёт
 *  и кто ловит). Пока событий нет. */
export type GameEvents = {}

type Handler = (...args: never[]) => void
const handlers = new Map<keyof GameEvents, Handler[]>()

export const bus = {
  on<K extends keyof GameEvents>(name: K, fn: GameEvents[K]): () => void {
    const list = handlers.get(name) ?? []
    list.push(fn as Handler)
    handlers.set(name, list)
    return () => bus.off(name, fn)
  },
  off<K extends keyof GameEvents>(name: K, fn: GameEvents[K]): void {
    const list = handlers.get(name)
    const i = list ? list.indexOf(fn as Handler) : -1
    if (list && i >= 0) list.splice(i, 1)
  },
  emit<K extends keyof GameEvents>(name: K, ...args: Parameters<GameEvents[K] & Handler>): void {
    for (const fn of [...(handlers.get(name) ?? [])]) (fn as (...a: unknown[]) => void)(...args)
  },
}

/** Строка для flow-тестов: `[evt] boot`, `[evt] haptic light …`. */
export const evt = (...parts: Array<string | number>): void => console.log("[evt] " + parts.join(" "))
