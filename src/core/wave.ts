// Волна залива — одна функция на всех: вода (`scene/weather.ts`) и качание кораблей (`scene/ships.ts`)
// берут высоту и наклон отсюда, поэтому лодки качаются в такт воде. Без SDK и без состояния.
import { WAVE } from "./controls"

/** Высота воды (м) и наклон лодки (рад) в точке (x, z) в момент `t` (секунды ночи) при ветре `wind`
 *  0…1 (`weather.wind`). Тихо — мелкая зыбь, шторм — высокая и резкая волна. Воспроизводимо: те же
 *  аргументы → тот же ответ. */
export const waveAt = (x: number, z: number, t: number, wind: number): { y: number; pitch: number; roll: number } => {
  const w = Math.max(0, Math.min(1, wind))
  const amp = WAVE.calmAmp + (WAVE.stormAmp - WAVE.calmAmp) * w
  const sp = WAVE.calmSpeed + (WAVE.stormSpeed - WAVE.calmSpeed) * w
  const k = WAVE.k
  const a = x * k + t * sp
  const b = z * k * 0.7 - t * sp * 0.8
  const y = amp * (Math.sin(a) * 0.6 + Math.sin(b) * 0.4)
  const roll = WAVE.tilt * amp * Math.cos(a)
  const pitch = WAVE.tilt * amp * Math.cos(b) * 0.7
  return { y, pitch, roll }
}
