// Общее состояние ночи — signal'ы, которые читают все области. У каждого указано, кто пишет;
// остальные только читают. Моменты (корабль дошёл, молния, оборот рукояти) — события `core/events.ts`.
import type { Stage } from "./events"
import type { DawnNotes, NightReport, ShipInfo } from "./report"

/** Что на экране: `intro` — проезд камеры к фонарной комнате, `start` — экран старта в одну фразу,
 *  `night` — идёт ночь, `paused` — приложение свёрнуто / экран «продолжить», `dawn` — итог.
 *  Пишет только `core/night.ts`. */
export type Phase = "intro" | "start" | "night" | "paused" | "dawn"
export const phase = signal<Phase>("intro")

/** Загрузочный экран перед проездом: модели берега грузятся, шейдеры греются — камера стоит, поверх
 *  экран «Маяк». Снимает касание «зажечь» (`ui/start.ts`, когда `loadStep` = 1) или пропуск/конец
 *  пролога (`scene/intro.ts`); пока true — пролог не играет. */
export const loading = signal(true)
/** Прогресс загрузки 0…1 (модели берега → шейдеры → пробный кадр; 1 — готово, ждём касания). Пишет только `scene/intro.ts`. */
export const loadStep = signal(0)

/** Этап ночи. Пишет только `core/night.ts` (по таблице `STAGES`). */
export const stage = signal<Stage>("calm")

/** Утро: этап `dawn` или итог. Фонарь гаснет (`scene/beam.ts`), рукоять прячется (`ui/crank.ts`), скалы видны
 *  без луча (`scene/bay.ts`), оставшиеся корабли сами идут в гавань (`scene/ships.ts`). Выводится из `phase` и `stage`. */
export const daylight = computed(() => phase.value === "dawn" || stage.value === "dawn")

/** Секунды с начала ночи (игровые, `clock`; на паузе стоят). Пишет только `core/night.ts`. */
export const nightTime = signal(0)

/** Сид ночи: задаёт скалы, корабли, имена и моменты молний. Пишет только `core/night.ts` при старте
 *  (случайный или из сценария ввода). */
export const seed = signal(1)

/** Погода сейчас — плавные значения 0…1 от этапа и времени. Пишет только `core/night.ts`;
 *  читают scene (туман, дождь, волны), ships (течение сносит потерянных), audio (громкость фона). */
export const weather = signal({
  /** Плотность тумана, 0…1. */
  fog: 0.2,
  /** Сила дождя, 0…1. */
  rain: 0,
  /** Ветер и волна, 0…1 (шторм — 1). */
  wind: 0,
  /** Течение, м/с по X и Z: сносит потерянные корабли. */
  current: { x: 0, z: 0 },
})

/** Яркость вспышки молнии сейчас, 0…1 (0 — нет вспышки). Пишет только `core/night.ts`; scene
 *  освещает весь залив и прореживает туман, пока > 0. */
export const flash = signal(0)

/** Пятно луча на воде, мировые метры (y = 0), всегда внутри `BAY` (`core/controls.ts`). Пишет только
 *  `device/input.ts` (сглаженное, из любого источника); читают луч, корабли, скалы. */
export const spot = signal({ x: 0, z: -40 })

/** Откуда идёт ввод. Пишет только `device/input.ts`. */
export type InputKind = "tilt" | "finger" | "script"
export const inputKind = signal<InputKind>("finger")

/** Завод лампы 0…1: 1 — луч полный, 0 — тусклый и короткий (`BEAM.dimFloor`). Пишет только
 *  `ui/crank.ts`; читают луч (радиус, яркость) и корабли/скалы (радиус «в луче» — `beamRadius` в `core/controls.ts`). */
export const lamp = signal(1)

/** Стекло фонарной: 0 — чистое, 1 — залито дождём. Пишет только `scene/glass.ts` (заливает по
 *  `weather.rain`, протирает на `wipe`); читают луч (рассеяние) и всё, что считает «в луче» —
 *  `beamRadius(lamp, glass)` в `core/controls.ts`. Новая ночь — 0. */
export const glass = signal(0)

/** Палец на рукояти (свайп идёт). Пишет только `ui/crank.ts`; читает `device/input.ts`: пока крутят,
 *  пятно от наклона держится — дрожь телефона от свайпа не сбивает луч. */
export const cranking = signal(false)

/** Сценарий ввода разрешил убывание завода (окно `InputScript.cranks`, трейлер): пока `inputKind` =
 *  `script`, завод убывает только при true. Пишет только `device/input.ts`; читает `ui/crank.ts`. */
export const lampDrain = signal(false)

/** Корабли этой ночи, порядок — порядок появления. Пишет только `scene/ships.ts`; читают HUD,
 *  `core/night.ts` (итог), ai. */
export const fleet = signal<ShipInfo[]>([])

/** Сколько в гавани / сколько всего было за ночь — HUD и рассвет. */
export const docked = computed(() => fleet.value.filter((s) => s.state === "docked").length)
export const total = computed(() => fleet.value.length)

/** Итог ночи для ИИ. Пишет только `core/night.ts` на рассвете (перед событием `dawn`). */
export const report = signal<NightReport | null>(null)

/** Записки капитанов и журнал смотрителя. Пишет только `ai/` (ответ ИИ или фоллбэк); `null` —
 *  ещё не пришли (итог «спасено N из M» показывается сразу, записки догружаются). */
export const dawnNotes = signal<DawnNotes | null>(null)

/** Немые подсказки первой ночи: что игрок ещё не сделал ни разу (за запуск). `tilt` — не сдвигал пятно,
 *  `ship` — ни одна лодка не была в луче (есть потерянная), `harbor` — лодка в луче, а в гавань ещё никто
 *  не входил; `wipe` — машет по стеклу на первом `glass wet` (до маха), раз за запуск. Пишет только `ui/coach.ts`; `scene/marks.ts` по ним
 *  ищет цели на экране. */
export const coach = signal({ tilt: false, ship: false, harbor: false, wipe: false })

/** Точка на экране, logical px: `x`, `y` — у воды, `top` — над мачтой / воротами. */
export type ScreenMark = { x: number; y: number; top: number }
/** Где на экране цели подсказок: лодка, которую осветить, и ворота гавани (`null` — подсказки нет). Пишет только `scene/marks.ts` (по `coach`); рисует `ui/coach.ts`. */
export const marks = signal<{ ship: ScreenMark | null; gate: ScreenMark | null }>({
  ship: null,
  gate: null,
})

/** Лучший результат «спасено» за все ночи. Пишет только `core/night.ts` (и сохраняет). */
export const best = signal(0)

/** Размер экрана сцены, логические px: `w`, `h` ([0, 0] до первого кадра). Пишет только `scene/world.ts`
 *  (system `Framing`); UI читает, чтобы подстроиться под портрет и узкие экраны. */
export const viewport = signal({ w: 0, h: 0 })
/** Экран выше, чем шире (портрет в предпросмотре и вебе; на телефоне ориентацию держит `app`). */
export const portrait = computed(() => viewport.value.h > viewport.value.w)
