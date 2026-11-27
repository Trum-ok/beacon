// Волна залива — одна функция на всех: вода (`scene/weather.ts`) и качание кораблей (`scene/ships.ts`)
// берут высоту и наклон отсюда, поэтому лодки качаются в такт воде. Без SDK и без состояния.
import { WAVE } from "./controls"

/** Волна на один момент: амплитуда (м) и сдвиги фаз бега. Считается раз на кадр (`waveFrame`), дальше
 *  высота в любой точке — `waveY` без объектов: так вода гоняет по ней ~1800 вершин. */
export type WaveFrame = { amp: number; ta: number; tb: number }

/** Синусы волны: y = amp · (A · sin(x·k + ta) + B · sin(z·k·KZ + tb)). Вода берёт их для нормалей. */
export const WAVE_SHAPE = { A: 0.6, B: 0.4, KZ: 0.7 }

/** Заполнить `out` для момента `t` (секунды ночи) при ветре `wind` 0…1 (`weather.wind`): тихо — мелкая
 *  зыбь, шторм — высокая и быстрая волна. */
export const waveFrame = (t: number, wind: number, out: WaveFrame): WaveFrame => {
  const w = Math.max(0, Math.min(1, wind))
  out.amp = WAVE.calmAmp + (WAVE.stormAmp - WAVE.calmAmp) * w
  const sp = WAVE.calmSpeed + (WAVE.stormSpeed - WAVE.calmSpeed) * w
  out.ta = t * sp
  out.tb = -(t * sp * 0.8)
  return out
}

/** Высота воды (м) в точке (x, z) при готовом `waveFrame`. */
export const waveY = (x: number, z: number, f: WaveFrame): number =>
  f.amp * (Math.sin(x * WAVE.k + f.ta) * WAVE_SHAPE.A + Math.sin(z * WAVE.k * WAVE_SHAPE.KZ + f.tb) * WAVE_SHAPE.B)

const frame: WaveFrame = { amp: 0, ta: 0, tb: 0 }

/** Высота воды (м) и наклон лодки (рад) в точке (x, z) в момент `t` (секунды ночи) при ветре `wind`
 *  0…1 (`weather.wind`). Тихо — мелкая зыбь, шторм — высокая и резкая волна. Воспроизводимо: те же
 *  аргументы → тот же ответ. Для лодок и пены (несколько точек на кадр); вода — `waveFrame` + `waveY`. */
export const waveAt = (x: number, z: number, t: number, wind: number): { y: number; pitch: number; roll: number } => {
  const f = waveFrame(t, wind, frame)
  const k = WAVE.k
  const a = x * k + f.ta
  const b = z * k * WAVE_SHAPE.KZ + f.tb
  const y = f.amp * (Math.sin(a) * WAVE_SHAPE.A + Math.sin(b) * WAVE_SHAPE.B)
  const roll = WAVE.tilt * f.amp * Math.cos(a)
  const pitch = WAVE.tilt * f.amp * Math.cos(b) * 0.7
  return { y, pitch, roll }
}
