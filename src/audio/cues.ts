// Какой звук на какое событие ночи: единственный слушатель шины в области audio.
// Таблица — docs/DESIGN.md, «Звук и вибрация»; вибрация на те же события — `device/haptics.ts`.
//
// Фон: море играет всегда (с загрузки), ветер и дождь — слои поверх, громкость — от `weather`
// (квантуется шагом 0,05, чтобы не дёргать плееры и лог каждый кадр). Гром — с задержкой по игровым
// часам после вспышки (дальше молния — позже гром): тот же сид → тот же кадр, и в видео тоже.
import { clock } from "../core/clock"
import { bus } from "../core/events"
import { loading, nightTime, weather } from "../core/state"
import { sound } from "./player"

/** Баланс фона: море = base + wind × ветер; слои ветра и дождя — их доля × сила погоды. */
const MIX = { seaBase: 0.6, seaWind: 0.3, wind: 0.75, rain: 0.75, dawnSea: 0.3 }
/** Музыка: громкость темы во вступлении, в тихом вечере (стихает под эмбиент), на рассвете; фейды, с. */
const MUSIC = { intro: 1, evening: 0.6, dawn: 1, introFade: 3, eveningFade: 4, outFade: 10, stormFade: 8, dawnFade: 6 }
/** Пролог вступления: ветер на палубе (снаружи громче, чем в фонарной комнате). */
const PROLOGUE = { wind: 0.5 }
/** Гром после вспышки: lead + (1 − сила) × spread, игровые с. */
const THUNDER = { lead: 0.5, spread: 1.4 }
/** Один корабль, мелькающий на краю луча, гудит не чаще раза в столько игровых секунд. */
const LIT_GAP = 2.5
/** Тревожный гудок у скал — один на весь залив не чаще раза в столько игровых секунд (несколько
 *  кораблей у камней не гудят наперебой). Вибрация — тот же интервал (`device/haptics.ts`). */
const WARN_GAP = 6

const q = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 20) / 20

/** Слой фона: тихо — плавно до нуля (дорожка остаётся: не пересоздавать плеер на каждый порыв),
 *  иначе включить / сменить громкость. Останавливает слои только рассвет. */
const layer = (id: string, v: number): void => {
  const level = q(v)
  if (level < 0.05) return sound.volume(id, 0, { fade: 2 })
  sound.loop(id, { volume: level, fade: 2 }) // уже играет — ничего
  sound.volume(id, level, { fade: 1 }) // та же громкость — ничего
}

export const installCues = (): void => {
  let dawn = false
  let thunder: number[] = [] // игровые секунды (clock.now), когда грянуть
  const litAt = new Map<number, number>()
  let warnAt = -Infinity

  sound.loop("ambient-sea", { volume: MIX.seaBase })
  sound.loop("music-theme", { volume: MUSIC.intro, fade: MUSIC.introFade })

  // «коснись, чтобы зажечь» на загрузке (`ui/start.ts`) снимает `loading` в обработчике касания — это
  // жест, разрешающий звук: море и тема вступления звучат с первого кадра пролога
  effect(() => {
    if (!loading.value) sound.unlock()
  })

  // фон ночи от погоды (на рассвете погоду не слушаем — там свой спад)
  effect(() => {
    const w = weather.value
    if (dawn) return
    layer("ambient-wind", w.wind * MIX.wind)
    layer("ambient-rain", w.rain * MIX.rain)
    sound.volume("ambient-sea", q(MIX.seaBase + MIX.seaWind * w.wind), { fade: 1.5 })
  })

  // отложенный гром — по кадрам ночи
  effect(() => {
    void nightTime.value
    if (!thunder.length) return
    const now = clock.now
    const due = thunder.filter((t) => t <= now)
    if (!due.length) return
    thunder = thunder.filter((t) => t > now)
    sound.once("thunder")
  })

  bus.on("night", () => {
    sound.unlock() // ночь зажигают касанием — это и есть жест, разрешающий звук
    dawn = false
    thunder = []
    litAt.clear()
    warnAt = -Infinity
    sound.loop("ambient-sea", { volume: MIX.seaBase })
    sound.volume("ambient-sea", MIX.seaBase, { fade: 2 })
    // тема вступления (или рассвета прошлой ночи) тише ведёт тихий вечер
    sound.loop("music-theme", { volume: MUSIC.evening, fade: MUSIC.eveningFade })
    sound.volume("music-theme", MUSIC.evening, { fade: MUSIC.eveningFade })
  })

  // туман — тема уходит под море; шторм — тревожный слой; рассвет — тема возвращается (bus dawn)
  bus.on("stage", (s) => {
    if (s === "fog") sound.stop("music-theme", { fade: MUSIC.outFade })
    else if (s === "storm") sound.loop("music-storm", { fade: MUSIC.stormFade })
  })

  bus.on("ship", (id, state) => {
    if (state === "lit") {
      const last = litAt.get(id)
      if (last !== undefined && clock.now - last < LIT_GAP) return
      litAt.set(id, clock.now)
      sound.once("horn-near")
    } else if (state === "docked") sound.once("bell")
    else if (state === "wrecked") sound.once("wreck")
  })
  bus.on("call", () => sound.once("horn-far"))
  bus.on("signal", () => sound.once("signal"))
  // вспышка — всегда «пшш-тинь»; ответивший корабль ещё и гудит, войдя в «луч» (`ship lit`)
  bus.on("reply", () => sound.once("flash"))
  bus.on("warn", () => {
    if (clock.now - warnAt < WARN_GAP) return
    warnAt = clock.now
    sound.once("horn-warn")
  })
  bus.on("gull", () => sound.once("gull"))
  bus.on("again", () => sound.once("gull", { volume: 0.6 })) // «Ещё ночь» — чайка провожает пролёт к фонарю
  // пролог вступления (#125): на палубе — ветер громче, луч нашёл — лодка гудит в ответ, чайка кричит;
  // в фонарной комнате ветер снова от погоды
  bus.on("intro", (beat) => {
    if (beat === "dark") sound.loop("ambient-wind", { volume: PROLOGUE.wind, fade: 1 })
    else if (beat === "found") sound.once("horn-near")
    else if (beat === "gull") sound.once("gull")
    else if (beat === "enter") sound.volume("ambient-wind", q(weather.value.wind * MIX.wind), { fade: 1.5 })
  })
  bus.on("lightning", (power) => {
    thunder.push(clock.now + THUNDER.lead + (1 - power) * THUNDER.spread)
  })
  bus.on("crank", () => sound.once("ratchet"))
  bus.on("lampLow", () => sound.once("click"))
  bus.on("wipe", () => sound.once("wipe"))
  bus.on("pin", () => sound.once("click")) // записки на стену — щелчок кнопки
  bus.on("share", () => sound.once("click")) // открытка ночи ушла в «Поделиться»
  bus.on("page", () => sound.once("page")) // лист стопки ушёл под низ — шорох бумаги (не `wipe`: в нём скрип-тон)
  bus.on("glass", (state) => {
    if (state === "wet") sound.once("drip")
  })

  bus.on("dawn", () => {
    dawn = true
    thunder = []
    sound.stop("ambient-wind", { fade: 4 })
    sound.stop("ambient-rain", { fade: 4 })
    sound.volume("ambient-sea", MIX.dawnSea, { fade: 6 }) // море стихает
    sound.once("gulls")
    sound.loop("music-theme", { volume: MUSIC.dawn, fade: MUSIC.dawnFade }) // кроссфейд со штормом
  })
}
