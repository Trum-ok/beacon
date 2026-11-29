// Чтение наклона телефона: чистые помощники над `device.motion` (градусы, без состояния): влево-вправо —
// курс `headingOf(attitude)` (повернуть, как фонарик), к горизонту — `gravTilt(gravity).lean`.
// `gravity` — направление силы тяжести в осях экрана (x → вправо, y → вниз, в g), SDK уже учёл поворот
// экрана; ориентация заперта в landscape (`src/boot.ts`). 29.11: раньше наклон считался из `attitude`
// (кватернион в мире) — на телефоне луч ходил будто сам по себе; `gravity` проще и прямо в осях экрана.
// Кто читает наклон и что из него строит («ноль», сглаживание, отображение) — у вызывающего.

export const deg = (rad: number): number => (rad * 180) / Math.PI

/** Угол в −180…180. */
export const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180

/** Мёртвая зона: |v| ≤ dz → 0, дальше — без скачка на краю зоны. */
export const deadzone = (v: number, dz: number): number => (Math.abs(v) <= dz ? 0 : v - Math.sign(v) * dz)

/** Мягкий предел: в середине — как есть, к краю плавно насыщается до ±lim. */
export const softLimit = (v: number, lim: number): number => lim * Math.tanh(v / lim)

/** Наклон по `gravity`, градусы.
 *  - `roll` — «баранка»: поворот телефона в плоскости экрана, 0 — экран стоит ровно, + — правый край вниз.
 *    От того, как низко держат телефон, не зависит.
 *  - `lean` — насколько экран отклонён от отвеса: 0 — телефон стоит вертикально, растёт, когда экран
 *    запрокидывают к небу (задняя камера смотрит вниз, к берегу). `zSign` — знак `g.z` в позе «ноля»
 *    (`gravity.z` в доках не описан): с ним `lean` непрерывен и через отвес; без z — по длине (x, y).
 *  - `upright` — доля силы тяжести в плоскости экрана (0 — лежит плашмя, 1 — стоит). */
export const gravTilt = (g: Vec3, zSign: number): { roll: number; lean: number; upright: number } => {
  const upright = Math.min(1, Math.hypot(g.x, g.y))
  const z = Math.abs(g.z) > 1e-3 ? zSign * g.z : Math.sqrt(Math.max(0, 1 - upright * upright))
  return { roll: deg(Math.atan2(g.x, g.y)), lean: deg(Math.atan2(z, upright)), upright }
}

/** Курс «фонарика» по `attitude`, градусы: куда повёрнут телефон вокруг отвеса (+ — повернули вправо,
 *  по часовой сверху). `attitude` — мир Y-up, как у камеры (`camera.quaternion = attitude`): берём правую
 *  ось экрана q·(1,0,0) в горизонтали — она горизонтальна при любом наклоне к себе / от себя, поэтому
 *  курс не путается с «к горизонту»; «баранка» (поворот в плоскости экрана) курс почти не трогает.
 *  29.11: раньше влево-вправо было «баранкой» — на телефоне это как руль машины, а не фонарик. */
export const headingOf = (q: { x: number; y: number; z: number; w: number }): number => {
  const { x, y, z, w } = q
  const rx = 1 - 2 * (y * y + z * z)
  const rz = 2 * (x * z - w * y)
  return deg(Math.atan2(rz, rx))
}

/** Включить датчик (если есть). `true` — `device.motion` можно читать; `false` — датчиков нет
 *  (симулятор, веб без разрешения, headless): ввод — пальцем. `interval` — с между отсчётами (60 Гц:
 *  на 30 Гц цель пятна шла ступеньками через кадр и наклон казался вязким). */
export const startMotion = (interval = 1 / 60): Promise<boolean> => {
  const m = device.motion
  if (!m.available) return Promise.resolve(false)
  return m.enabled ? Promise.resolve(true) : m.start({ interval })
}
