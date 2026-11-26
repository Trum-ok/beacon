// Планы камеры-режиссёра. План = имя + функция позы (где камера, куда смотрит, fov) от героя.
// Новый план на ходу — новый элемент `WALK_SHOTS`; режиссёр (`camera.ts`) берёт их по кругу.
// Позы — в мировых координатах; сглаживание, переходы и «не под землю» — забота режиссёра.
// Стороны: слева по ходу — море (туда камере можно), справа — дюны и пальмы (туда нельзя).

/** Что план знает о кадре. Всё в мировых координатах, векторы направления — единичные в XZ. */
export type ShotContext = {
  /** Герой у ног. */
  hero: Vec3
  /** Ось кадра: куда идёт тропа у героя (сглаженно). Не взгляд героя — тот крутится, пока он
   *  ходит к костру и обратно, а планы на ходу должны стоять вдоль тропы. */
  heading: Vec3
  /** Вправо от оси (к дюнам). */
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

/** Точка относительно героя: `side` — вправо, `up` — вверх, `fwd` — вперёд по оси. */
const near = (c: ShotContext, side: number, up: number, fwd: number, from: Vec3 = c.hero): Vec3 =>
  new Vec3(
    from.x + c.right.x * side + c.heading.x * fwd,
    from.y + up,
    from.z + c.right.z * side + c.heading.z * fwd,
  )

const smoothstep = (g: number): number => g * g * (3 - 2 * g)
const ease = (t: number, over: number): number => smoothstep(Math.min(1, t / over))

/** Онбординг: тёплый общий план сзади, взгляд вперёд-влево — к морю; герой стоит на тропе в верхней
 *  половине кадра, правее центра — над карточкой (она занимает нижние ~45 % портрета). Взгляд опущен
 *  ниже героя, поэтому он выше центра; горизонт с морем и тропа впереди — в верхней трети.
 *  Камера очень медленно наезжает — первый кадр записи живой. */
export const START: Shot = {
  name: "start",
  pose: (c) => {
    const push = ease(c.time, 40)
    return {
      eye: near(c, 2.8 - 0.5 * push, 4.4 - 0.3 * push, -10 + 1.2 * push),
      target: near(c, -2.2, -1.8, 3),
      fov: 57,
    }
  },
}

/** Сзади-сверху, чуть из-за плеча: герой в нижней трети, тропа уходит вверх кадра.
 *  Средний план с запасом — сюда же камера возвращается с привала. */
export const BEHIND: Shot = {
  name: "behind",
  pose: (c) => ({
    eye: near(c, 1.2 + 0.6 * Math.sin(c.time * 0.11), 3.6, -8.5),
    target: near(c, 0, 0.6, 4 + 2 * c.pace),
    fov: 45,
  }),
}

/** Сбоку на тропе, со стороны моря: камера едет рядом чуть впереди, герой медленно её обгоняет;
 *  за ним — дюны. */
export const SIDE: Shot = {
  name: "side",
  pose: (c) => {
    const lead = 2.5 - 2.5 * ease(c.time, 45) // чуть впереди → вровень
    return {
      eye: near(c, -9.5, 1.5, lead),
      target: near(c, 0, 0.8, 0.6 * c.pace),
      fov: 35,
    }
  },
}

/** Спереди, со стороны моря, невысоко: герой идёт на камеру, за ним — пройденная тропа. */
export const FRONT: Shot = {
  name: "front",
  pose: (c) => {
    const back = ease(c.time, 30) // камера медленно отступает перед ним
    return {
      eye: near(c, -2.6, 1.7, 7 + 1.2 * back),
      target: near(c, 0, 0.85, 0),
      fov: 40,
    }
  },
}

/** Общий план сверху сзади со стороны моря: маленький путник на длинной тропе, море и берег.
 *  Кран медленно поднимается. */
export const HIGH: Shot = {
  name: "high",
  pose: (c) => {
    const rise = ease(c.time, 40)
    return {
      eye: near(c, -6.5, 6 + 2 * rise, -10),
      target: near(c, 2, 0, 6),
      fov: 50,
    }
  },
}

/** Планы на ходу — по кругу в этом порядке: каждый соседний переход — облёт со стороны моря
 *  (сзади → сбоку → спереди → сверху сзади → сзади), камера не перелетает через дюны. */
export const WALK_SHOTS: Shot[] = [BEHIND, SIDE, FRONT, HIGH]

/** Точка фокуса привала. Подменить одной строкой, когда появится костёр:
 *  `campFocus.get = () => camp.firePosition`. `null` — кадрируем одного героя. */
export const campFocus: { get: () => Vec3 | null } = { get: () => null }

/** Привал: тёплый средний план чуть сверху, сбоку-спереди со стороны моря; в кадре герой и костёр. */
export const CAMP: Shot = {
  name: "camp",
  pose: (c) => {
    const f = c.focus
    // ось кадра — от героя к костру; пока костра нет — вдоль тропы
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
    // Камера за костром, сверху и заметно вбок (вперёд по тропе) — луч к лицу сидящего героя
    // проходит над пламенем и мимо него; оба не режутся краем узкого кадра.
    return {
      eye: near(axis, -2.8 + orbit, 4.6, 5.2, mid),
      target: near(axis, 0, 0.5, -0.3, mid),
      fov: 50,
    }
  },
}
