// Общая шина событий: области не знают друг о друге, только об этих событиях.
// SDK не даёт общего Emitter (только у scene/node/aspect свои), поэтому — свой маленький.

import type { ShipState } from "./report"

/** Этап ночи (таблица — `core/night.ts`, `STAGES`). `dawn` — ночь кончилась, на экране итог. */
export type Stage = "calm" | "fog" | "rain" | "storm" | "dawn"

/** События игры: имя → сигнатура обработчика. Новое событие — одна строка здесь (с тем, кто шлёт
 *  и кто ловит). Состояние (этап, пятно, завод, флот) — signal'ы `core/state.ts`; здесь — моменты. */
export type GameEvents = {
  /** Ночь началась (первая или повтор). Шлёт `core/night.ts`; ловят все: сброс кораблей, звука, HUD. */
  night: (seed: number) => void
  /** Новый этап ночи. Шлёт `core/night.ts`; ловят погода (scene), эмбиент (audio), подсказки (ui). */
  stage: (stage: Stage) => void
  /** Молния: вспышка на 0,3–0,5 с, туман редеет. Моменты задаёт `core/night.ts` по сиду (воспроизводимо);
   *  ловят scene (вспышка), audio (гром с задержкой), device (вибрация `thud`). */
  lightning: (power: number) => void
  /** Корабль сменил состояние. Шлёт `scene/ships.ts`; ловят audio (гудок, колокол, треск), device
   *  (вибрация), ui (HUD), `core/night.ts` (все дошли — рассвет раньше). */
  ship: (id: number, state: ShipState, prev: ShipState | null) => void
  /** Потерянный корабль зовёт (дальний гудок). Шлёт `scene/ships.ts`; ловит audio. */
  call: (id: number) => void
  /** Корабль начал мигать огнём — просит луч (`FLASH.signalAfter` с потерянным). Шлёт
   *  `scene/ships.ts`; ловит audio (сигнальный свисток). */
  signal: (id: number) => void
  /** Маяк ответил на сигнал: луч поймал мигающий корабль `id`. Шлёт `scene/ships.ts`; ловят audio, device
   *  (вибрация, фонарик), ui (журнал кораблей). */
  reply: (id: number) => void
  /** Мах пальцем по стеклу (протирка), `n` — номер маха за ночь. Шлёт `device/input.ts` (палец или
   *  сценарий); ловит `scene/glass.ts`. */
  wipe: (n: number) => void
  /** Стекло залило (`wet`, `glass` ≥ `GLASS.wetFrom`) или протёрли (`clear`, < `GLASS.clearBelow`). Шлёт
   *  `scene/glass.ts`; ловят audio (капли / скрип), ui (подсказка «протри»). */
  glass: (state: "wet" | "clear") => void
  /** Корабль идёт на скалу — тревожный гудок. Шлёт `scene/ships.ts`; ловят audio, device. */
  warn: (id: number) => void
  /** Чайка попала в луч и вскрикнула (не чаще `GULLS.cryGap` на чайку). Шлёт `scene/gulls.ts`; ловит audio. */
  gull: (id: number) => void
  /** Такт пролога вступления (#125): `dark` — мы на палубе в темноте, `lamp` — маяк вспыхнул, `found` —
   *  луч лёг на палубу, `gull` — чайка вспорхнула с мачты, `enter` — камера вошла в фонарную комнату.
   *  Шлёт `scene/intro.ts`; ловит audio (ветер, гудок, крик). */
  intro: (beat: "dark" | "lamp" | "found" | "gull" | "enter") => void
  /** Рукоять провернули на оборот. Шлёт `ui/crank.ts`; ловят audio (храповик), device (вибрация). */
  crank: (charge: number) => void
  /** Сценарий ввода крутит рукоять (`InputScript.cranks`, трейлер): кадр жеста, `k` — доля 0…1, `phase` —
   *  касание / ведение / отпустил. Шлёт `device/input.ts`; ловит `ui/crank.ts` (ведёт палец по кругу). */
  crankScript: (k: number, phase: "start" | "move" | "end") => void
  /** Долго нет касаний — лампа тускнеет, подсказка, щелчок. Шлёт `ui/crank.ts`; ловит audio. */
  lampLow: () => void
  /** Рассвет: итог готов (`report` уже в `core/state.ts`). Шлёт `core/night.ts`; ловят ui, ai. */
  dawn: () => void
  /** Пролёт рассвета сел на пейзаж с маяком. Шлёт `scene/finale.ts`; ловит ui (итог проявляет журнал). */
  landscape: () => void
  /** «Ещё ночь» на рассвете: итог уходит, камера летит с пейзажа к фонарю маяка, под вспышкой огня —
   *  новая ночь (`startNight` зовёт `scene/finale.ts` в конце пролёта). Шлёт `core/night.ts` (`againNight`);
   *  ловят scene (пролёт), ui (итог гаснет), audio (чайка). */
  again: () => void
  /** Записки этой ночи (`dawnNotes`) — на стену фонарной комнаты. Шлёт `ui/dawn.ts` (кнопка «на стену»); ловит `scene/notes-wall.ts`. */
  pin: () => void
  /** Открытку ночи отдали в системное меню «Поделиться». Шлёт `ui/dawn.ts` (кнопка, `ui/postcard.ts`);
   *  ловят audio (щелчок), device (вибрация). */
  share: () => void
  /** Листнули стопку записок на рассвете: `index` — номер верхнего листа после листания (0 — обложка), `total` —
   *  листов в стопке. Шлёт `ui/dawn.ts`; ловят audio (шорох бумаги), device (вибрация). */
  page: (index: number, total: number) => void
  /** Приложение свернули / вернули. Шлёт `device/lifecycle.ts`; ночь встаёт / продолжается. */
  pause: () => void
  resume: () => void
  /** Снять «ноль» наклона с текущей позы. Шлют старт ночи и «продолжить»; ловит `device/input.ts`. */
  recenter: () => void
}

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
  emit<K extends keyof GameEvents>(name: K, ...args: Parameters<GameEvents[K]>): void {
    for (const fn of [...(handlers.get(name) ?? [])]) (fn as (...a: unknown[]) => void)(...args)
  },
}

let frameNo = 0

/** Номер кадра для логов. Двигает только system `Clock` (`core/clock.ts`). */
export const setFrame = (f: number): void => { frameNo = f }

/** Строка для flow-тестов и видео: `[evt] boot f=0`, `[evt] ship 2 docked f=812`. Номер кадра — в
 *  конце, чтобы `expect.log` искал по началу строки; по нему Remotion подкладывает звук. */
export const evt = (...parts: Array<string | number>): void =>
  console.log("[evt] " + parts.join(" ") + " f=" + frameNo)
