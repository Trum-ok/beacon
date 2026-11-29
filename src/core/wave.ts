// Волна залива — одна функция на всех: вода (`scene/weather.ts`, сетка и шейдер `water.mat`) и качание
// кораблей (`scene/ships.ts`) берут высоту и наклон отсюда, поэтому лодки качаются в такт воде. Без SDK
// и без состояния.
import { WAVE } from "./controls"

/** Сколько бегущих волн в сумме (шейдер `water.mat` держит ровно 4 — по компоненте float4). */
export const WAVE_N = 4

/** Форма волны: y = amp · Σ A[i] · sin(kx[i]·x + kz[i]·z + ph[i]). Четыре волны бегут по ветру веером
 *  под неосевыми, не кратными углами, длины несоизмеримы (×1, ×1.41, ×0.67, ×2.17 от `WAVE.k`) —
 *  гребни рвутся и сходятся пятнами, решётки и видимого периода нет. Скорость — по глубокой воде:
 *  фаза бежит ∝ √k (короткие — медленнее). `kx`/`kz` — волновой вектор, 1/м; шейдер берёт их
 *  параметрами `wkx`/`wkz`/`wa`. */
const DIR = [23, -31, 58, -74] // град от +z (к берегу)
const KF = [1.0, 1.41, 0.67, 2.17]
const AMP = [0.42, 0.28, 0.2, 0.1]
const PH0 = [0, 2.1, 4.4, 1.3] // рад — разбег фаз, чтобы в t = 0 гребни не совпадали
export const WAVE_SHAPE = {
  kx: DIR.map((d, i) => Math.sin((d * Math.PI) / 180) * KF[i] * WAVE.k),
  kz: DIR.map((d, i) => Math.cos((d * Math.PI) / 180) * KF[i] * WAVE.k),
  A: AMP,
  /** Относительная скорость фазы: √(kf). */
  w: KF.map((f) => Math.sqrt(f)),
  ph0: PH0,
  /** Делитель уклона → наклон лодки (рад на ед. уклона): прежняя качка при той же высоте. */
  slope: 0.5 * WAVE.k,
}

/** Огибающая зыби — «группы волн»: медленные косые пятна, где волна выше, где ниже (×1 ± `amp`),
 *  плывут по ветру. Без неё четыре синуса читаются ровной машинной рябью на всём заливе. Та же формула —
 *  в шейдере `water.mat` (`swell`): нормали и высоты в такт. `k*` — 1/м, `w*` — рад/с волнового времени. */
export const SWELL = { amp: 0.6, k1x: 0.047, k1z: 0.031, w1: 0.13, k2x: -0.029, k2z: 0.053, w2: 0.09, ph2: 1.3 }

/** Множитель высоты зыби в точке (x, z) в момент `t` (секунды волны): 1 ± `amp`. */
export const swell = (x: number, z: number, t: number): number =>
  1 + SWELL.amp * Math.sin(SWELL.k1x * x + SWELL.k1z * z - SWELL.w1 * t) * Math.sin(SWELL.k2x * x + SWELL.k2z * z + SWELL.w2 * t + SWELL.ph2)

/** Волна на один момент: амплитуда (м) и фазы бега каждой волны. Считается раз на кадр (`waveFrame`),
 *  дальше высота в любой точке — `waveY` без объектов: так вода гоняет по ней ~1800 вершин. */
export type WaveFrame = { amp: number; ph: number[]; t: number }

/** Пустой `WaveFrame` — завести раз и отдавать в `waveFrame`. */
export const newWaveFrame = (): WaveFrame => ({ amp: 0, ph: [0, 0, 0, 0], t: 0 })

/** Заполнить `out` для момента `t` (секунды ночи) при ветре `wind` 0…1 (`weather.wind`): тихо — мелкая
 *  зыбь, шторм — высокая и быстрая волна. */
export const waveFrame = (t: number, wind: number, out: WaveFrame): WaveFrame => {
  const w = Math.max(0, Math.min(1, wind))
  out.amp = WAVE.calmAmp + (WAVE.stormAmp - WAVE.calmAmp) * w
  out.t = t
  const sp = WAVE.calmSpeed + (WAVE.stormSpeed - WAVE.calmSpeed) * w
  for (let i = 0; i < WAVE_N; i++) out.ph[i] = WAVE_SHAPE.ph0[i] - t * sp * WAVE_SHAPE.w[i]
  return out
}

/** Высота воды (м) в точке (x, z) при готовом `waveFrame`. */
export const waveY = (x: number, z: number, f: WaveFrame): number => {
  const S = WAVE_SHAPE
  let y = 0
  for (let i = 0; i < WAVE_N; i++) y += S.A[i] * Math.sin(S.kx[i] * x + S.kz[i] * z + f.ph[i])
  return f.amp * y * swell(x, z, f.t)
}

const frame: WaveFrame = newWaveFrame()

/** Волна в точке: высота воды (м) и наклон лодки (рад). */
export type WavePoint = { y: number; pitch: number; roll: number }

/** Заполнить `out` высотой воды (м) и наклоном лодки (рад) в точке (x, z) в момент `t` (секунды ночи)
 *  при ветре `wind` 0…1 (`weather.wind`). Тихо — мелкая зыбь, шторм — высокая и резкая волна.
 *  Воспроизводимо: те же аргументы → тот же ответ. Без объектов: вызывающий держит свой `out` и
 *  забирает поля сразу. Для лодок и пены (несколько точек на кадр); вода — `waveFrame` + `waveY`.
 *  Крен — по уклону вдоль x, тангаж — вдоль z (те же производные, что нормали воды). */
export const waveAt = (x: number, z: number, t: number, wind: number, out: WavePoint): WavePoint => {
  const f = waveFrame(t, wind, frame)
  const S = WAVE_SHAPE
  let y = 0
  let dx = 0
  let dz = 0
  for (let i = 0; i < WAVE_N; i++) {
    const a = S.kx[i] * x + S.kz[i] * z + f.ph[i]
    const c = S.A[i] * Math.cos(a)
    y += S.A[i] * Math.sin(a)
    dx += c * S.kx[i]
    dz += c * S.kz[i]
  }
  const amp = f.amp * swell(x, z, t)
  out.y = amp * y
  out.roll = (WAVE.tilt * amp * dx) / S.slope
  out.pitch = ((WAVE.tilt * amp * dz) / S.slope) * 0.7
  return out
}
