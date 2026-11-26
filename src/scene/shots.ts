// Планы камеры-режиссёра. План = имя + функция позы (где камера, куда смотрит, fov) от героя.
// Новый план на ходу — новый элемент `WALK_SHOTS`; режиссёр (`camera.ts`) сам будет его выбирать.
// Позы — в мировых координатах; сглаживание, переходы и «не под землю» — забота режиссёра.

/** Что план знает о кадре. Всё в мировых координатах, векторы направления — единичные в XZ. */
export type ShotContext = {
  /** Герой у ног. */
  hero: Vec3
  /** Куда смотрит герой (сглаженный поворот). */
  heading: Vec3
  /** Вправо от героя. */
  right: Vec3
  /** 0 — стоит, 1 — идёт полным шагом. */
  pace: number
  /** Реальные секунды с начала этого плана. */
  time: number
  /** Точка фокуса привала (костёр); `null` — пока не известна. См. `campFocus`. */
  focus: Vec3 | null
}

export type Pose = { eye: Vec3; target: Vec3; fov: number }

export type Shot = {
  /** Для лога `[evt] shot <name>`. */
  name: string
  pose(c: ShotContext): Pose
}

/** Точка относительно героя: `side` — вправо, `up` — вверх, `fwd` — вперёд по взгляду. */
const near = (c: ShotContext, side: number, up: number, fwd: number, from: Vec3 = c.hero): Vec3 =>
  new Vec3(
    from.x + c.right.x * side + c.heading.x * fwd,
    from.y + up,
    from.z + c.right.z * side + c.heading.z * fwd,
  )

const smoothstep = (g: number): number => g * g * (3 - 2 * g)

/** Сзади-сверху, чуть из-за плеча: герой в нижней трети, тропа уходит вверх кадра. */
export const BEHIND: Shot = {
  name: "behind",
  pose: (c) => ({
    eye: near(c, 1.2 + 0.6 * Math.sin(c.time * 0.11), 3.6, -8),
    target: near(c, 0, 0.6, 4 + 2 * c.pace),
    fov: 45,
  }),
}

/** Сбоку на тропе, со стороны моря (слева по ходу; справа дюны и пальмы — в них камере нельзя):
 *  камера едет рядом чуть впереди, герой медленно её обгоняет; за ним — дюны. */
export const SIDE: Shot = {
  name: "side",
  pose: (c) => {
    const lead = 2.5 - 2.5 * smoothstep(Math.min(1, c.time / 45)) // чуть впереди → вровень
    return {
      eye: near(c, -9.5, 1.5, lead),
      target: near(c, 0, 0.8, 0.6 * c.pace),
      fov: 35,
    }
  },
}

/** Планы на ходу. Режиссёр меняет их по кругу случайно (не тот же подряд). */
export const WALK_SHOTS: Shot[] = [BEHIND, SIDE]

/** Точка фокуса привала. Подменить одной строкой, когда появится костёр:
 *  `campFocus.get = () => camp.firePosition`. `null` — кадрируем одного героя. */
export const campFocus: { get: () => Vec3 | null } = { get: () => null }

/** Привал: тёплый средний план чуть сверху, сбоку-спереди со стороны моря; в кадре герой и костёр. */
export const CAMP: Shot = {
  name: "camp",
  pose: (c) => {
    const f = c.focus
    // ось кадра — от героя к костру; пока костра нет — вдоль взгляда героя
    let ax = c.heading
    let mid = c.hero
    if (f) {
      const dx = f.x - c.hero.x
      const dz = f.z - c.hero.z
      const len = Math.hypot(dx, dz)
      if (len > 0.3) ax = new Vec3(dx / len, 0, dz / len)
      mid = new Vec3((c.hero.x + f.x) / 2, (c.hero.y + f.y) / 2, (c.hero.z + f.z) / 2)
    }
    const axis = { ...c, heading: ax, right: new Vec3(-ax.z, 0, ax.x) }
    const orbit = 0.25 * Math.sin(c.time * 0.12) // медленно «дышит» вокруг
    // Через огонь на героя: в портрете костёр внизу кадра, герой за ним, лицом к нам.
    // Камера по оси за костром, чуть вбок к морю — оба не режутся краем узкого кадра.
    return {
      eye: near(axis, -1.6 + orbit, 3.4, 5.2, mid),
      target: near(axis, 0, 0.5, -0.3, mid),
      fov: 42,
    }
  },
}
