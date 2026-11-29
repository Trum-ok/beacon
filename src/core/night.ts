// Ночь — одна дуга ~2,5 мин: этапы по таймеру, погода, моменты молний, рассвет и итог.
// Единственный писатель `phase`, `stage`, `nightTime`, `seed`, `weather`, `flash`, `report`, `best`
// (`core/state.ts`). Кораблями не управляет: только читает `fleet` для итога.
import { Clock, clock, setSpeed, speed } from "./clock"
import { bus, evt, type Stage } from "./events"
import type { NightReport } from "./report"
import { loadSave, writeSave } from "./save"
import { best, fleet, flash, nightTime, phase, report, seed, stage, weather } from "./state"

/** Этапы ночи по порядку: с какой секунды начинается и сколько кораблей на заливе одновременно.
 *  Числа — стартовые (docs/DESIGN.md, «Ночь — одна дуга»), подбираем на плейтесте. Дождь и шторм
 *  укорочены на плейтесте 29.11 (было 45 и 55 с): слишком тяжело и долго до рассвета. */
export const STAGES: { stage: Stage; from: number; ships: number }[] = [
  { stage: "calm", from: 0, ships: 1 },
  { stage: "fog", from: 30, ships: 2 },
  { stage: "rain", from: 60, ships: 2 },
  { stage: "storm", from: 85, ships: 3 },
  { stage: "dawn", from: 120, ships: 0 },
]

/** Длина ночи, с: на этой секунде — рассвет. */
export const NIGHT_LENGTH = 140

/** Погода каждого этапа (куда плавно идёт `weather`). Каждый этап добавляет одну силу:
 *  туман → скалы прячутся, дождь → течение, шторм → ветер и молнии, рассвет — всё стихает.
 *  `current` — сила течения, м/с (направление — по сиду). */
const WEATHER: Record<Stage, { fog: number; rain: number; wind: number; current: number }> = {
  calm: { fog: 0.2, rain: 0, wind: 0.1, current: 0 },
  fog: { fog: 0.7, rain: 0, wind: 0.15, current: 0 },
  rain: { fog: 0.55, rain: 0.6, wind: 0.45, current: 0.35 },
  storm: { fog: 0.5, rain: 1, wind: 1, current: 0.6 },
  dawn: { fog: 0.15, rain: 0, wind: 0.15, current: 0 },
}

/** с — за сколько погода проходит ~63 % пути к значениям нового этапа (плавный переход). */
const WEATHER_EASE = 5

/** Молнии в шторме: первая через `lead` с после начала шторма, дальше через `gap` с; вспышка
 *  длится `dur` с с силой `power`. Конкретные числа — по сиду. */
const LIGHTNING = { lead: 3, gap: [5, 11], dur: [0.3, 0.5], power: [0.6, 1] } as const

/** Ключ и версия рекорда «спасено» в `localStorage`. */
const BEST_KEY = "mayak.best"
const BEST_VERSION = 1

/** Детерминированный ГПСЧ (mulberry32): тот же сид → те же числа. */
const rng = (s: number): (() => number) => {
  let a = s >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const lerp = (r: readonly [number, number], k: number): number => r[0] + (r[1] - r[0]) * k

const stageAt = (t: number): Stage => {
  let s: Stage = STAGES[0].stage
  for (const row of STAGES) if (t >= row.from) s = row.stage
  return s
}
const stageFrom = (s: Stage): number => STAGES.find((r) => r.stage === s)?.from ?? 0

/** Моменты молний этой ночи и направление течения — считаются при старте из сида. */
let bolts: { at: number; dur: number; power: number }[] = []
let nextBolt = 0
let flashLeft = 0
let flashDur = 1
let flashPower = 0
let currentDir = { x: 1, z: 0 }

/** Конец вступления: проезд камеры доехал (`end`, `scene/intro.ts`) или его пропустили касанием
 *  (`skip`, `ui/start.ts`) — на экране старт. Только из `phase` = `intro`. */
export const endIntro = (how: "end" | "skip"): void => {
  if (phase.value !== "intro") return
  phase.value = "start"
  evt("intro", how)
}

// рекорд — с прошлых запусков
best.value = loadSave(BEST_KEY, BEST_VERSION, (x): x is number => typeof x === "number" && x >= 0) ?? 0

/** Начать ночь (первую или повтор) с этим сидом; без сида — новый случайный. Зовут экран старта
 *  (`ui/`) и сценарий ввода (`device/`, сид из сценария). */
export const startNight = (nightSeed?: number): void => {
  const s = nightSeed ?? 1 + Math.floor(Math.random() * 999999)
  const r = rng(s)

  // молнии шторма — по сиду
  bolts = []
  const end = stageFrom("dawn")
  for (let at = stageFrom("storm") + LIGHTNING.lead; at < end; at += lerp(LIGHTNING.gap, r())) {
    bolts.push({ at, dur: lerp(LIGHTNING.dur, r()), power: lerp(LIGHTNING.power, r()) })
  }
  nextBolt = 0
  flashLeft = 0
  // течение — поперёк залива, в одну из сторон, чуть к берегу или от него
  const ang = (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.6
  currentDir = { x: Math.cos(ang), z: Math.sin(ang) }

  leaving = false
  seed.value = s
  report.value = null
  nightTime.value = 0
  flash.value = 0
  const w = WEATHER.calm
  weather.value = { fog: w.fog, rain: w.rain, wind: w.wind, current: { x: 0, z: 0 } }
  stage.value = "calm"
  phase.value = "night"
  clock.reset()

  evt("night", s)
  bus.emit("night", s)
  evt("stage", "calm")
  bus.emit("stage", "calm")
  bus.emit("recenter")
}

/** «Ещё ночь» уже нажата — пролёт к фонарю идёт, повторное касание не считается. */
let leaving = false

/** «Ещё ночь» на рассвете (`ui/dawn.ts`): не сразу ночь, а пролёт с пейзажа обратно в фонарную комнату
 *  (`scene/finale.ts`), который в конце сам зовёт `startNight()`. Только из `phase` = `dawn`, один раз. */
export const againNight = (): void => {
  if (phase.value !== "dawn" || leaving) return
  leaving = true
  evt("again")
  bus.emit("again")
}

/** «Продолжить» после паузы: ночь идёт дальше, ноль наклона — с текущей позы. Зовёт HUD (`ui/hud.ts`). */
export const continueNight = (): void => {
  if (phase.value !== "paused") return
  phase.value = "night"
  evt("continue")
  bus.emit("recenter")
}

// Разработка и flow-тесты: клавиша F — ускорение ночи ×30 и обратно (на телефоне клавиатуры нет).
const FAST = 30
Input.on("keydown", (e) => {
  if (e.code === "KeyF") setSpeed(speed.value === 1 ? FAST : 1)
})

/** Пауза: ночь встаёт, на экране меню паузы (`ui/hud.ts`). `menu` — кнопка паузы в HUD или Escape,
 *  `app` — приложение свернули. Только из `phase` = `night`. */
export const pauseNight = (why: "menu" | "app"): void => {
  if (phase.value !== "night") return
  phase.value = "paused"
  evt("pause", why)
}

// приложение свернули — ночь встаёт; вернули — ждёт «продолжить» (HUD)
bus.on("pause", () => pauseNight("app"))

/** Рассвет: итог из `fleet`, событие `dawn`, рекорд. Кто не дошёл (`lost` / `lit`), в итоге —
 *  `waited`; `scene/ships.ts` по событию `dawn` сам переводит их в `waited`. */
const finishNight = (): void => {
  const ships = fleet.value
  const r: NightReport = {
    seed: seed.value,
    ships: ships.map((s) => ({
      name: s.name,
      kind: s.kind,
      outcome: s.state === "docked" ? "docked" : s.state === "wrecked" ? "wrecked" : "waited",
      lostTimes: s.lostTimes,
      ...(s.nearMiss ? { nearMiss: s.nearMiss } : {}),
    })),
  }
  const saved = r.ships.filter((s) => s.outcome === "docked").length
  flash.value = 0
  report.value = r
  phase.value = "dawn"
  if (saved > best.value) {
    best.value = saved
    writeSave(BEST_KEY, BEST_VERSION, saved)
  }
  evt("dawn", "saved=" + saved, "of=" + r.ships.length)
  bus.emit("dawn")
}

const ease = (from: number, to: number, k: number): number => from + (to - from) * k

/** Ведёт дугу ночи по `clock`. Подключает `src/boot.ts` сразу после `Clock`. */
export class Night extends System<"night"> {
  static after = [Clock]
  update(): void {
    if (phase.value !== "night") return
    const dt = clock.dt
    const t = nightTime.value + dt
    nightTime.value = t

    // этапы — по порядку, даже если кадр перескочил несколько
    const target = stageAt(Math.min(t, NIGHT_LENGTH))
    const order = STAGES.map((r) => r.stage)
    while (order.indexOf(stage.value) < order.indexOf(target)) {
      const next = order[order.indexOf(stage.value) + 1]
      stage.value = next
      evt("stage", next)
      bus.emit("stage", next)
    }

    // погода — плавно к значениям этапа
    const w = weather.value
    const to = WEATHER[stage.value]
    const k = 1 - Math.exp(-dt / WEATHER_EASE)
    const cur = Math.hypot(w.current.x, w.current.z)
    const c = ease(cur, to.current, k)
    weather.value = {
      fog: ease(w.fog, to.fog, k),
      rain: ease(w.rain, to.rain, k),
      wind: ease(w.wind, to.wind, k),
      current: { x: currentDir.x * c, z: currentDir.z * c },
    }

    // молнии — в моменты по сиду
    while (nextBolt < bolts.length && t >= bolts[nextBolt].at) {
      const b = bolts[nextBolt++]
      flashLeft = b.dur
      flashDur = b.dur
      flashPower = b.power
      evt("lightning", b.power.toFixed(2))
      bus.emit("lightning", b.power)
    }
    if (flashLeft > 0) flashLeft = Math.max(0, flashLeft - dt)
    // резкая вспышка, мягкое угасание
    const f = flashLeft > 0 ? flashPower * Math.pow(flashLeft / flashDur, 0.6) : 0
    if (f !== flash.value) flash.value = f

    // рассвет: по таймеру, или раньше — на этапе «рассвет», когда все корабли в гавани или разбиты
    const ships = fleet.value
    const allDone = ships.length > 0 && ships.every((s) => s.state === "docked" || s.state === "wrecked")
    if (t >= NIGHT_LENGTH || (stage.value === "dawn" && allDone)) finishNight()
  }
}
