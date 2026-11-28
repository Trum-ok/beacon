// Шины микшера (#105): звук отвечает тому, что в кадре. Стекло фонарной залило дождём — залив за ним
// глохнет (lowpass шин `outside` и `thunder` опускается по степени заливки), протёр — снова звучит ясно.
// Фонарная комната (`inside`: рукоять, щелчок, вспышка, протирка, капли) — лёгкий reverb маленькой
// комнаты; гром — эхо по силе молнии. На рассвете эффекты плавно снимаются.
//
// Какой звук на какой шине — `catalog.ts` (`bus`). Шины есть только у бэкенда `audio`
// (`audio.supported`); на AudioPlayer (Android, веб) ничего не меняем — лог `[evt] sound bus none`.
// Изменения шины SDK сглаживает сам; lowpass ещё и квантуем (шаг заливки 0,1), чтобы не дёргать фильтр
// и лог каждый кадр. Лог: `[evt] sound bus <имя> lowpass|reverb|echo <значение>`.
import { bus as events, evt } from "../core/events"
import { glass } from "../core/state"

/** Заливка стекла → срез lowpass: чище `from` — фильтр выкл., дальше — от `open` до `shut` Гц (по
 *  экспоненте: на слух ровно). `step` — шаг квантования заливки. */
const MUFFLE = { from: 0.1, open: 8000, shut: 1200, step: 0.1 }
/** Фонарная комната: маленькая, деревянная, суховатая. */
const ROOM = { roomSize: 0.3, damping: 0.55, width: 0.7, mix: 0.14, preDelay: 0.004 }
/** Эхо грома: сильная (близкая) молния — короче и гуще повторы, дальняя — реже и тише. */
const THUNDER_ECHO = { delayNear: 0.22, delayFar: 0.5, decayNear: 0.45, decayFar: 0.3, mix: 0.32 }
/** Рассвет: lowpass открывается по шагу раз в столько мс. */
const DAWN_STEP_MS = 250

const OUTSIDE = ["outside", "thunder"] as const

/** Квантованная заливка (0, 0.1 … 1) → срез, Гц; null — фильтр выключен. */
const cutoff = (g: number): number | null => {
  if (g < MUFFLE.from) return null
  const t = (g - MUFFLE.from) / (1 - MUFFLE.from)
  return Math.round((MUFFLE.open * Math.pow(MUFFLE.shut / MUFFLE.open, t)) / 100) * 100
}
const quant = (g: number): number => Math.round(Math.max(0, Math.min(1, g)) / MUFFLE.step) * MUFFLE.step

/** Подключает `sound.ts` (`installSound`). */
export const installBuses = (): void => {
  if (!audio.supported) return evt("sound", "bus", "none")
  const inside = audio.bus("inside")
  const thunder = audio.bus("thunder")

  let level = 0 // текущая квантованная заливка, которую слышно
  let dawn = false
  let dawnTimer = 0

  const setMuffle = (g: number): void => {
    if (g === level) return
    level = g
    const hz = cutoff(g)
    for (const name of OUTSIDE) audio.bus(name).lowpass = hz
    evt("sound", "bus", "outside", "lowpass", hz ?? "off")
  }

  const setRoom = (on: boolean): void => {
    inside.reverb = on ? ROOM : null
    evt("sound", "bus", "inside", "reverb", on ? ROOM.mix : "off")
  }

  const stopDawn = (): void => {
    clearInterval(dawnTimer)
    dawnTimer = 0
  }

  setRoom(true)

  effect(() => {
    const g = quant(glass.value)
    if (!dawn) setMuffle(g)
  })

  events.on("lightning", (power) => {
    const p = Math.max(0, Math.min(1, power))
    const echo = {
      delay: THUNDER_ECHO.delayFar + (THUNDER_ECHO.delayNear - THUNDER_ECHO.delayFar) * p,
      decay: THUNDER_ECHO.decayFar + (THUNDER_ECHO.decayNear - THUNDER_ECHO.decayFar) * p,
      mix: THUNDER_ECHO.mix,
    }
    thunder.echo = echo
    evt("sound", "bus", "thunder", "echo", Math.round(echo.delay * 100) / 100)
  })

  events.on("night", () => {
    stopDawn()
    dawn = false
    thunder.echo = null
    setRoom(true)
    setMuffle(quant(glass.value))
  })

  events.on("dawn", () => {
    dawn = true
    thunder.echo = null
    evt("sound", "bus", "thunder", "echo", "off")
    setRoom(false)
    stopDawn()
    // заливка плавно «стекает» к нулю: фильтр открывается по шагу, без скачка
    dawnTimer = setInterval(() => {
      if (level <= 0) return stopDawn()
      setMuffle(quant(level - MUFFLE.step))
    }, DAWN_STEP_MS)
  })
}
