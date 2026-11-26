// Камера-режиссёр. Третье лицо; на ходу сама меняет план каждые 20–60 с РЕАЛЬНОГО времени
// (ускорение ×60 планы не торопит), на привале — план «на костёр». Планы — `shots.ts`.
// Переход — плавный облёт вокруг героя по дуге (угол, радиус, высота): камера не проходит сквозь
// него, а он не вылетает из кадра; высота камеры не ниже земли (`groundHeight`).
// Поза сглаживается относительно героя, а не в мире: на ×60 камера не отстаёт, на поворотах
// тропы и при старте/остановке не дёргается.
// Лог для тестов: `[evt] shot <имя> n=<номер смены> [hold=<с до следующей смены>s]` (n=0 — при запуске).
import { evt } from "../core/events"
import { mode } from "../core/state"
import { Hero } from "./hero"
import { CAMP, campFocus, WALK_SHOTS, type Pose, type Shot, type ShotContext } from "./shots"
import { groundHeight, onOriginShift, SEA_LEVEL } from "./trail"

const HOLD_MIN = 20 // с — сколько держится план на ходу
const HOLD_MAX = 60
const HOLD_FIRST = 30 // первая смена в сессии — не позже: на показе всё случается в первую минуту
const BLEND = 3 // с — переход между планами на ходу
const BLEND_CAMP = 2.2 // с — на привал и обратно (быстрее: это ответ на действие человека)
const FOLLOW = 3 // 1/с — сглаживание позы относительно героя
const CLEARANCE = 0.5 // м — камера не ниже земли (и воды) + столько

const smootherstep = (g: number): number => g * g * g * (g * (g * 6 - 15) + 10)
const wrapRad = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))
const mix = (a: number, b: number, t: number): number => a + (b - a) * t

/** Детерминированно 0..1 от номера: монтаж не зависит от сида и места на тропе (и тестируем). */
const rand = (n: number): number => {
  let h = Math.imul(0x9e3779b9, 0x85ebca6b) ^ Math.imul(n + 1, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Смесь двух поз — облёт вокруг героя `pivot`: камера идёт по дуге (угол, радиус, высота),
 *  а цель раскладывается в осях «от камеры к герою» (вдоль, вбок, вверх) и смешивается в них.
 *  Так герой всё время на линии взгляда и не вылетает из узкого портретного кадра. */
const blendPose = (a: Pose, b: Pose, t: number, pivot: Vec3): Pose => {
  const split = (p: Pose) => {
    const dx = p.eye.x - pivot.x
    const dz = p.eye.z - pivot.z
    const r = Math.hypot(dx, dz)
    const ux = r > 0.01 ? -dx / r : 0 // от камеры к герою, по земле
    const uz = r > 0.01 ? -dz / r : -1
    const tx = p.target.x - pivot.x
    const tz = p.target.z - pivot.z
    return {
      ang: Math.atan2(dz, dx),
      r,
      h: p.eye.y - pivot.y,
      along: tx * ux + tz * uz,
      side: tx * -uz + tz * ux,
      up: p.target.y - pivot.y,
    }
  }
  const pa = split(a)
  const pb = split(b)
  const ang = pa.ang + wrapRad(pb.ang - pa.ang) * t
  const r = mix(pa.r, pb.r, t)
  const eye = new Vec3(pivot.x + Math.cos(ang) * r, pivot.y + mix(pa.h, pb.h, t), pivot.z + Math.sin(ang) * r)
  const ux = -Math.cos(ang)
  const uz = -Math.sin(ang)
  const along = mix(pa.along, pb.along, t)
  const side = mix(pa.side, pb.side, t)
  const target = new Vec3(
    pivot.x + ux * along - uz * side,
    pivot.y + mix(pa.up, pb.up, t),
    pivot.z + uz * along + ux * side,
  )
  return { eye, target, fov: mix(a.fov, b.fov, t) }
}

/** Снимок позы в системе героя — «откуда» для перехода, начатого посреди другого перехода. */
const frozen = (p: Pose, c: ShotContext): Shot => {
  const local = (v: Vec3) => {
    const dx = v.x - c.hero.x
    const dz = v.z - c.hero.z
    return [dx * c.right.x + dz * c.right.z, v.y - c.hero.y, dx * c.heading.x + dz * c.heading.z]
  }
  const e = local(p.eye)
  const g = local(p.target)
  const world = (q: ShotContext, l: number[]) =>
    new Vec3(
      q.hero.x + q.right.x * l[0] + q.heading.x * l[2],
      q.hero.y + l[1],
      q.hero.z + q.right.z * l[0] + q.heading.z * l[2],
    )
  return { name: "blend", pose: (q) => ({ eye: world(q, e), target: world(q, g), fov: p.fov }) }
}

export class CameraRig extends System<"cameraRig"> {
  static after = [Hero]

  private shot: Shot = WALK_SHOTS[0]
  private shotTime = 0
  private from: Shot | null = null
  private fromTime = 0
  private blend = 1 // 0..1 — прогресс перехода from → shot
  private blendTime = BLEND
  private walkShot: Shot = WALK_SHOTS[0] // к какому плану вернуться с привала
  private hold = HOLD_MIN // с до следующей смены на ходу
  private changes = 0
  private holds = 0 // сколько раз выбирали длительность — номер для `rand`
  private lastMode = ""
  private last: Pose | null = null // показанная поза
  // сглаженная поза относительно героя
  private eyeOff: Vec3 | null = null
  private targetOff = new Vec3()
  private fov = 0

  onAttach(): void {
    // Сглаженная поза хранится относительно героя — перенос центра мира её не касается;
    // в координатах сцены между кадрами живёт только `last` (снимок для перехода).
    onOriginShift((dx, dz) => {
      const l = this.last
      if (!l) return
      this.last = {
        eye: new Vec3(l.eye.x + dx, l.eye.y, l.eye.z + dz),
        target: new Vec3(l.target.x + dx, l.target.y, l.target.z + dz),
        fov: l.fov,
      }
    })
    evt("shot", `${this.shot.name} n=0`) // до старта: план держится, пока не пошёл
  }

  /** Имя текущего плана (для отладки и HUD). */
  get current(): string { return this.shot.name }

  update(dt: number): void {
    const hero = this.scene.get(Hero)
    if (!hero) return
    const step = Math.min(dt, 0.25) // после сна/сворачивания — без скачка
    const c = this.context(hero, 0)

    this.direct(step, c)

    this.shotTime += step
    this.fromTime += step
    if (this.blend < 1) this.blend = Math.min(1, this.blend + step / this.blendTime)

    const to = this.shot.pose({ ...c, time: this.shotTime })
    const pose =
      this.from && this.blend < 1
        ? blendPose(this.from.pose({ ...c, time: this.fromTime }), to, smootherstep(this.blend), c.hero)
        : to
    if (this.blend >= 1) this.from = null
    this.last = pose
    this.apply(pose, c.hero, step)
  }

  /** Решает, какой план сейчас: по режиму и по таймеру на ходу. */
  private direct(dt: number, c: ShotContext): void {
    const m = mode.value
    if (m !== this.lastMode) {
      const from = this.lastMode
      this.lastMode = m
      if (m === "camp") this.cut(CAMP, BLEND_CAMP, c)
      else if (m === "walk") {
        this.hold = this.nextHold(from === "start" || from === "" ? HOLD_FIRST : HOLD_MAX)
        // старт с онбординга — тот же план, что был: смены нет, но таймер пошёл
        if (!this.cut(this.walkShot, BLEND_CAMP, c))
          evt("shot", `${this.shot.name} n=${this.changes} hold=${this.hold.toFixed(1)}s`)
      } else this.cut(WALK_SHOTS[0], BLEND_CAMP, c) // онбординг
      return
    }
    if (m !== "walk") return
    this.hold -= dt
    if (this.hold > 0) return
    this.hold = this.nextHold()
    this.cut(this.pickWalk(), BLEND, c)
  }

  /** Переход на план `next` за `time` с. false — он уже на экране, смены нет. */
  private cut(next: Shot, time: number, c: ShotContext): boolean {
    if (WALK_SHOTS.includes(next)) this.walkShot = next
    if (next === this.shot && this.blend >= 1) return false
    if (this.last) {
      // «откуда» — то, что сейчас на экране; посреди перехода — его снимок
      this.from = this.blend < 1 ? frozen(this.last, c) : this.shot
      this.fromTime = this.blend < 1 ? 0 : this.shotTime
      this.blend = 0
      this.blendTime = time
    }
    this.shot = next
    this.shotTime = 0
    this.changes += 1
    const hold = mode.value === "walk" ? ` hold=${this.hold.toFixed(1)}s` : ""
    evt("shot", `${next.name} n=${this.changes}${hold}`)
    return true
  }

  /** Следующий план на ходу: случайный, но не тот же. */
  private pickWalk(): Shot {
    const others = WALK_SHOTS.filter((s) => s !== this.shot)
    if (others.length === 0) return this.shot
    return others[Math.floor(rand(1000 + this.changes) * others.length)]
  }

  private nextHold(max = HOLD_MAX): number {
    this.holds += 1
    return mix(HOLD_MIN, max, rand(this.holds))
  }

  private context(hero: Hero, time: number): ShotContext {
    const f = hero.heading
    return {
      hero: hero.position,
      heading: f,
      right: new Vec3(-f.z, 0, f.x),
      pace: hero.pace,
      time,
      focus: campFocus.get(),
    }
  }

  private apply(pose: Pose, hero: Vec3, dt: number): void {
    const eyeOff = pose.eye.sub(hero)
    const targetOff = pose.target.sub(hero)
    if (!this.eyeOff) {
      this.eyeOff = eyeOff
      this.targetOff = targetOff
      this.fov = pose.fov
    } else {
      const k = 1 - Math.exp(-FOLLOW * dt)
      this.eyeOff = this.eyeOff.lerp(eyeOff, k)
      this.targetOff = this.targetOff.lerp(targetOff, k)
      this.fov = mix(this.fov, pose.fov, k)
    }
    const eye = hero.add(this.eyeOff)
    eye.y = Math.max(eye.y, Math.max(groundHeight(eye.x, eye.z), SEA_LEVEL) + CLEARANCE)
    const cam = this.scene.camera
    cam.position = [eye.x, eye.y, eye.z]
    const t = hero.add(this.targetOff)
    cam.lookAt([t.x, t.y, t.z])
    if (Math.abs(cam.fov - this.fov) > 0.05) cam.fov = this.fov
  }
}
