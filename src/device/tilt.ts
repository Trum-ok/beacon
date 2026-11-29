// Чтение наклона телефона: чистые помощники над `device.motion.attitude` (градусы, без состояния).
// Ориентация заперта в landscape (`src/boot.ts`): мировой кадр attitude уже учитывает поворот экрана,
// а «вперёд» телефона (−Z) от ориентации не зависит — пересчёта осей не нужно.
// Кто читает наклон и что из него строит («ноль», сглаживание, отображение) — у вызывающего.

export const deg = (rad: number): number => (rad * 180) / Math.PI

/** Угол в −180…180. */
export const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180

/** Мёртвая зона: |v| ≤ dz → 0, дальше — без скачка на краю зоны. */
export const deadzone = (v: number, dz: number): number => (Math.abs(v) <= dz ? 0 : v - Math.sign(v) * dz)

/** Мягкий предел: в середине — как есть, к краю плавно насыщается до ±lim. */
export const softLimit = (v: number, lim: number): number => lim * Math.tanh(v / lim)

const clampUnit = (x: number): number => Math.max(-1, Math.min(1, x))

/** Куда смотрит телефон (−Z) → рыскание и тангаж в мире, градусы; `flat` — смотрит почти отвесно
 *  (лежит на столе: |тангаж| > ~80°). Для прицела не годится — рыскание здесь у отвеса неустойчиво
 *  (чувствительность ~1/cos тангажа, у порога — скачки); прицел — `relTilt` от позы «ноля». */
export const aim = (q: Quat): { yaw: number; pitch: number; flat: boolean } => {
  const f = q.rotateVec3([0, 0, -1])
  const y = clampUnit(f.y)
  return { yaw: deg(Math.atan2(f.x, -f.z)), pitch: deg(Math.asin(y)), flat: Math.abs(y) > 0.985 }
}

/** Поза телефона: его оси (вправо по экрану, вверх по экрану, из экрана к игроку) в мире. */
export type Pose = { x: Vec3; y: Vec3; z: Vec3 }

export const poseOf = (q: Quat): Pose => ({
  x: q.rotateVec3([1, 0, 0]),
  y: q.rotateVec3([0, 1, 0]),
  z: q.rotateVec3([0, 0, 1]),
})

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z

/** Наклон от позы «ноля» в её же осях, градусы — без особых точек у отвеса (в отличие от `aim`):
 *  `yaw` — поворот вокруг «вверх» экрана (+ — вправо), `pitch` — вокруг «вправо» (+ — задняя камера к
 *  горизонту), `roll` — руль вокруг оси экрана (+ — правый край вверх). */
export const relTilt = (zero: Pose, q: Quat): { yaw: number; pitch: number; roll: number } => {
  const f = q.rotateVec3([0, 0, -1])
  const r = q.rotateVec3([1, 0, 0])
  const fx = dot(f, zero.x)
  const fy = dot(f, zero.y)
  const fz = dot(f, zero.z)
  return { yaw: deg(Math.atan2(fx, -fz)), pitch: deg(Math.asin(clampUnit(fy))), roll: deg(Math.asin(clampUnit(dot(r, zero.y)))) }
}

/** Влево-вправо из `relTilt`: поворот телефона вокруг вертикали при позе «ноля» с тангажом `pitch0` (°)
 *  раскладывается на рыскание (× cos) и руль (× sin) в осях телефона — сумма с этими весами даёт тот же
 *  угол поворота при любом тангаже. Руль («наклоняй телефон» как баранку) сам по себе тоже ведёт —
 *  с весом не меньше `rollMin`. + — вправо. */
export const steer = (yaw: number, roll: number, pitch0: number, rollMin: number): number => {
  const p = (pitch0 * Math.PI) / 180
  return yaw * Math.cos(p) - roll * Math.max(Math.abs(Math.sin(p)), rollMin)
}

/** Включить датчик (если есть). `true` — `device.motion.attitude` можно читать; `false` — датчиков нет
 *  (симулятор, веб без разрешения, headless): ввод — пальцем. `interval` — с между отсчётами (60 Гц:
 *  на 30 Гц цель пятна шла ступеньками через кадр и наклон казался вязким). */
export const startMotion = (interval = 1 / 60): Promise<boolean> => {
  const m = device.motion
  if (!m.available) return Promise.resolve(false)
  return m.enabled ? Promise.resolve(true) : m.start({ interval })
}
