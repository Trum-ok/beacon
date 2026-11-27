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

/** Куда смотрит телефон (−Z) → рыскание и тангаж, градусы; `flat` — смотрит почти отвесно, рыскание
 *  тогда не определено. */
export const aim = (q: Quat): { yaw: number; pitch: number; flat: boolean } => {
  const f = q.rotateVec3([0, 0, -1])
  const y = Math.max(-1, Math.min(1, f.y))
  return { yaw: deg(Math.atan2(f.x, -f.z)), pitch: deg(Math.asin(y)), flat: Math.abs(y) > 0.94 }
}

/** Включить датчик (если есть). `true` — `device.motion.attitude` можно читать; `false` — датчиков нет
 *  (симулятор, веб без разрешения, headless): ввод — пальцем. `interval` — с между отсчётами. */
export const startMotion = (interval = 1 / 30): Promise<boolean> => {
  const m = device.motion
  if (!m.available) return Promise.resolve(false)
  return m.enabled ? Promise.resolve(true) : m.start({ interval })
}
