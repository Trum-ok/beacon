// Камера-режиссёр. Третье лицо; на ходу сама меняет план, на привале — план «на костёр»,
// в лагере — тот же ракурс с местом под карточку итога, на онбординге — общий план, где герой слева от карточки. Планы — `shots.ts`.
//
// Сколько держится план на ходу. Мерило — путь: план держится 22–66 м (20–60 с шага на ×1), то есть
// реальное время делится на ускорение, но не короче 5–8 с — иначе на ×60 кадр мелькал бы раз в
// полсекунды. Итог: ×1 — 20–60 с, ×2 — 10–30 с, ×10 и ×60 — 5–8 с. Первый план после «В путь» —
// короче: 8–10 с на ×1 (на показе и записи без ускорения первая смена — в первые секунды).
// Удержание считается долей (`holdLeft` 1 → 0), поэтому смена ускорения посреди плана сразу меняет
// оставшееся время.
// Переход между планами — не короче 2.4 с на ускорении (3 с на ×1).
//
// Переход — облёт вокруг героя по дуге (угол, радиус, высота): камера не проходит сквозь него, а он
// не вылетает из кадра. Сглаживание позы — тоже по дуге, а не по прямой: прямая (хорда) при повороте
// плана подводила камеру вплотную к герою. Радиус не меньше `MIN_RADIUS`, высота — не ниже земли.
// Поза хранится относительно героя: на ×60 камера не отстаёт, на поворотах тропы не дёргается.
// Ось планов на ходу — сглаженное направление тропы, а не взгляд героя: пока он ходит к костру
// и обратно, план не крутится вместе с ним.
//
// Осмотр на привале (#38): `look` (наклон / свайп, пишет `device/look.ts`) облетает камерой точку между
// героем и костром — поверх плана и его сглаживания, своим мягким сглаживанием, в пределах `LOOK_LIMIT`.
// Вращается весь «штатив» (глаз и цель) вокруг этой точки, поэтому герой с огнём стоят на своём месте
// в кадре, а за ними поворачивается мир; взгляд вдобавок чуть ведёт в сторону наклона (LOOK_GAZE). Вне
// привала цель — 0, и камера плавно возвращается к плану.
//
// Где на экране макушка героя — `heroHead` (для пузыря мысли), пишется вне хода и ещё секунду после.
//
// Лог для тестов: `[evt] shot <имя> n=<номер смены> [hold=<с до следующей смены>s]` (n=0 — при запуске);
// `[evt] shot look yaw=… pitch=…` — показанный поворот взгляда сдвинулся на ≥ 10°.
import { speed } from "../core/clock"
import { evt } from "../core/events"
import { distance, heroHead, LOOK_LIMIT, look, mode } from "../core/state"
import { Hero } from "./hero"
import { BEHIND, CAMP, campFocus, FINISH, START, WALK_SHOTS, type Pose, type Shot, type ShotContext } from "./shots"
import { groundHeight, onOriginShift, SEA_LEVEL, trailPoint } from "./trail"

const HOLD_MIN = 20 // с на ×1 — сколько держится план на ходу (≈ 22–66 м пути)
const HOLD_MAX = 60
const HOLD_FIRST_MIN = 8 // с на ×1 — первый план после «В путь»: на показе всё случается сразу
const HOLD_FIRST_MAX = 10
const HOLD_FAST_MIN = 5 // с — нижний предел удержания на ускорении
const HOLD_FAST_MAX = 8
const BLEND = 3 // с — переход между планами на ходу (×1)
const BLEND_FAST = 2.4 // с — то же на ускорении
const BLEND_CAMP = 2.2 // с — на привал (быстрее: это ответ на действие человека)
const BLEND_BACK = 2.8 // с — с привала на ход: герой встаёт и идёт к тропе, камера отходит
const BLEND_GO = 3.5 // с — с онбординга на ход: герой трогается
const FOLLOW = 3 // 1/с — сглаживание позы относительно героя
const AXIS_RATE = 1.5 // 1/с — сглаживание оси кадра (направления тропы)
const CLEARANCE = 0.5 // м — камера не ниже земли (и воды) + столько
const MIN_RADIUS = 3.5 // м — по земле от героя: ближе камера не подходит
const LOOK_RATE = 7 // 1/с — сглаживание осмотра: за пальцем без рывков, наклон без дрожи
const LOOK_LOG_STEP = 10 // ° — как часто писать `shot look`
const LOOK_GAZE = 0.25 // доля осмотра, на которую взгляд ещё и поворачивается (точка облёта уходит от центра)
const HEAD_UP = 0.3 // м над макушкой — откуда растёт хвост мысли
const HEAD_GRACE = 1 // с после ухода с привала ещё пишем `heroHead`: пузырь гаснет на месте
const LOOK_ORBIT_PITCH = 0.7 // доля тангажа на облёт по высоте: смотришь вверх — камера опускается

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

/** Реальные секунды удержания плана для доли `r` (0..1) при текущем ускорении (правило — в шапке);
 *  `min`–`max` — диапазон на ×1. */
const holdSeconds = (r: number, min: number, max: number): number =>
  Math.max(mix(HOLD_FAST_MIN, HOLD_FAST_MAX, r), mix(min, max, r) / Math.max(1, speed.value))

/** Смесь двух поз — облёт вокруг героя `pivot`: камера идёт по дуге (угол, радиус, высота),
 *  а цель раскладывается в осях «от камеры к герою» (вдоль, вбок, вверх) и смешивается в них.
 *  Так герой всё время на линии взгляда и не вылетает из кадра.
 *  `raw` — линейный прогресс перехода: если камера отходит (радиус растёт), радиус идёт
 *  с опережением — сначала отойти, потом облететь (с привала камера не висит у спины героя). */
const blendPose = (a: Pose, b: Pose, t: number, pivot: Vec3, raw?: number): Pose => {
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
  const tr = raw !== undefined && pb.r > pa.r ? 1 - (1 - raw) ** 3 : t
  const ang = pa.ang + wrapRad(pb.ang - pa.ang) * t
  const r = Math.max(MIN_RADIUS, mix(pa.r, pb.r, tr))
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

  private shot: Shot = START
  private shotTime = 0
  private from: Shot | null = null
  private fromTime = 0
  private blend = 1 // 0..1 — прогресс перехода from → shot
  private blendTime = BLEND
  private holdLeft = 1 // доля удержания плана на ходу, 1 → 0
  private holdR = 0 // 0..1 — длительность этого удержания (см. `holdSeconds`)
  private holdMin = HOLD_MIN // с на ×1 — диапазон этого удержания
  private holdMax = HOLD_MAX
  private changes = 0
  private holds = 0 // сколько раз выбирали длительность — номер для `rand`
  private lastMode = ""
  private last: Pose | null = null // показанная поза
  private axisYaw: number | null = null // рад, сглаженное направление тропы
  // сглаженная поза относительно героя
  private eyeOff: Vec3 | null = null
  private targetOff = new Vec3()
  private fov = 0
  // показанный осмотр, градусы (сглаженный `look`)
  private lookYaw = 0
  private lookPitch = 0
  private lookLogged = { yaw: 0, pitch: 0 }
  private headFor = 0 // с — сколько ещё писать `heroHead`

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
    const c = this.context(hero, step)

    this.direct(step, c)

    this.shotTime += step
    this.fromTime += step
    if (this.blend < 1) this.blend = Math.min(1, this.blend + step / this.blendTime)

    const to = this.shot.pose({ ...c, time: this.shotTime })
    const pose =
      this.from && this.blend < 1
        ? blendPose(
            this.from.pose({ ...c, time: this.fromTime }),
            to,
            smootherstep(this.blend),
            c.hero,
            this.blend,
          )
        : to
    if (this.blend >= 1) this.from = null
    this.last = pose
    this.apply(pose, c.hero, step)
    this.head(hero, step)
  }

  /** Макушка героя на экран → `heroHead`. Только вне хода (+ HEAD_GRACE) и при сдвиге больше 0,5 px. */
  private head(hero: Hero, dt: number): void {
    this.headFor = mode.value === "walk" ? Math.max(0, this.headFor - dt) : HEAD_GRACE
    if (this.headFor <= 0) return
    const cam = this.scene.camera
    const p = hero.position
    const top = new Vec3(p.x, p.y + Hero.HEIGHT * (1 - Hero.SIT_DROP * hero.sitting) + HEAD_UP, p.z)
    if (cam.forward.dot(top.sub(cam.worldPosition)) <= 0) {
      if (heroHead.peek() !== null) heroHead.value = null
      return
    }
    const w = device.width
    const h = device.height
    const ndc = Mat4.perspective(cam.fov * DEG2RAD, w / h, cam.near, cam.far).mul(cam.worldMatrix.invert()).transformPoint(top)
    const x = ((ndc.x + 1) / 2) * w
    const y = ((1 - ndc.y) / 2) * h
    const was = heroHead.peek()
    if (was && Math.abs(was.x - x) < 0.5 && Math.abs(was.y - y) < 0.5) return
    heroHead.value = { x, y }
  }

  /** Решает, какой план сейчас: по режиму и по таймеру на ходу. */
  private direct(dt: number, c: ShotContext): void {
    const m = mode.value
    if (m !== this.lastMode) {
      const from = this.lastMode
      this.lastMode = m
      if (m === "camp") this.cut(CAMP, BLEND_CAMP, c)
      else if (m === "finish") this.cut(FINISH, BLEND_CAMP, c) // лагерь: тот же ракурс, место под карточку
      else if (m === "walk") {
        const first = from === "start" || from === ""
        if (first) this.newHold(HOLD_FIRST_MIN, HOLD_FIRST_MAX)
        else this.newHold()
        // с онбординга и с привала — всегда средний план сзади: герой трогается / идёт к тропе
        this.cut(BEHIND, first ? BLEND_GO : BLEND_BACK, c)
      } else if (from !== "") this.cut(START, BLEND_BACK, c) // онбординг после «Закончить»
      return
    }
    if (m !== "walk") return
    this.holdLeft -= dt / holdSeconds(this.holdR, this.holdMin, this.holdMax)
    if (this.holdLeft > 0) return
    this.newHold()
    this.cut(this.nextWalk(), speed.value > 1 ? BLEND_FAST : BLEND, c)
  }

  /** Переход на план `next` за `time` с. false — он уже на экране, смены нет. */
  private cut(next: Shot, time: number, c: ShotContext): boolean {
    if (next === this.shot && this.blend >= 1) {
      this.log()
      return false
    }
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
    this.log()
    return true
  }

  private log(): void {
    const hold = mode.value === "walk" ? ` hold=${holdSeconds(this.holdR, this.holdMin, this.holdMax).toFixed(1)}s` : ""
    evt("shot", `${this.shot.name} n=${this.changes}${hold}`)
  }

  /** Следующий план на ходу — по кругу `WALK_SHOTS` (соседние переходы облетают со стороны моря). */
  private nextWalk(): Shot {
    const i = WALK_SHOTS.indexOf(this.shot)
    return WALK_SHOTS[(i + 1) % WALK_SHOTS.length]
  }

  private newHold(min = HOLD_MIN, max = HOLD_MAX): void {
    this.holds += 1
    this.holdR = rand(this.holds)
    this.holdMin = min
    this.holdMax = max
    this.holdLeft = 1
  }

  /** Контекст кадра; ось — направление тропы по хорде ±L у героя, сглаженное во времени.
   *  L — путь за ~0.7 с: на ×60 (66 м/с) изгибы тропы с волной 60–140 м пролетают за 1–2 с, и
   *  ось по месту крутилась бы вслед за ними, отставая на полоборота; по длинной хорде камера
   *  держит общее направление, а герой петляет в кадре. */
  private context(hero: Hero, dt: number): ShotContext {
    const d = distance.value
    const span = 3 + 0.8 * Math.max(1, speed.value)
    const a = trailPoint(Math.max(0, d - span))
    const b = trailPoint(d + span)
    const want = Math.atan2(b.z - a.z, b.x - a.x)
    if (this.axisYaw === null) this.axisYaw = want
    else this.axisYaw += wrapRad(want - this.axisYaw) * (1 - Math.exp(-AXIS_RATE * dt))
    const f = new Vec3(Math.cos(this.axisYaw), 0, Math.sin(this.axisYaw))
    return {
      hero: hero.position,
      heading: f,
      right: new Vec3(-f.z, 0, f.x),
      pace: hero.pace,
      time: 0,
      focus: campFocus.get(),
    }
  }

  /** Показать позу: сглаживание относительно героя — по дуге вокруг него (как переход). */
  private apply(pose: Pose, hero: Vec3, dt: number): void {
    let shown = pose
    if (this.eyeOff) {
      const prev = { eye: hero.add(this.eyeOff), target: hero.add(this.targetOff), fov: this.fov }
      shown = blendPose(prev, pose, 1 - Math.exp(-FOLLOW * dt), hero)
    }
    this.eyeOff = shown.eye.sub(hero)
    this.targetOff = shown.target.sub(hero)
    this.fov = shown.fov
    const { eye, target: t } = this.lookAround(shown.eye, shown.target, hero, dt)
    eye.y = Math.max(eye.y, Math.max(groundHeight(eye.x, eye.z), SEA_LEVEL) + CLEARANCE)
    const cam = this.scene.camera
    cam.position = [eye.x, eye.y, eye.z]
    cam.lookAt([t.x, t.y, t.z])
    if (Math.abs(cam.fov - this.fov) > 0.05) cam.fov = this.fov
  }

  /** Осмотр: облёт глаза и цели вокруг точки между героем и костром, плюс лёгкий поворот взгляда. */
  private lookAround(eye: Vec3, target: Vec3, hero: Vec3, dt: number): { eye: Vec3; target: Vec3 } {
    const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v))
    const want = mode.value === "camp" ? look.value : { yaw: 0, pitch: 0 }
    const k = 1 - Math.exp(-LOOK_RATE * dt)
    this.lookYaw += (clamp(want.yaw, LOOK_LIMIT.yaw) - this.lookYaw) * k
    this.lookPitch += (clamp(want.pitch, LOOK_LIMIT.pitch) - this.lookPitch) * k
    if (Math.abs(this.lookYaw) < 0.01 && Math.abs(this.lookPitch) < 0.01) {
      this.lookYaw = 0
      this.lookPitch = 0
    }
    const l = this.lookLogged
    if (Math.abs(this.lookYaw - l.yaw) >= LOOK_LOG_STEP || Math.abs(this.lookPitch - l.pitch) >= LOOK_LOG_STEP) {
      this.lookLogged = { yaw: this.lookYaw, pitch: this.lookPitch }
      evt("shot", `look yaw=${Math.round(this.lookYaw)} pitch=${Math.round(this.lookPitch)}`)
    }
    if (this.lookYaw === 0 && this.lookPitch === 0) return { eye: new Vec3(eye), target }

    const rad = Math.PI / 180
    // точка облёта: между героем и огнём, на уровне груди сидящего
    const fire = campFocus.get()
    const pivot = fire
      ? new Vec3((hero.x + fire.x) / 2, (hero.y + fire.y) / 2 + 0.5, (hero.z + fire.z) / 2)
      : new Vec3(hero.x, hero.y + 0.5, hero.z)
    // yaw > 0 — вправо: поворот вокруг Y на −yaw (положительный поворот ведёт −Z к −X, влево)
    const a = -this.lookYaw * rad
    const rotY = (v: Vec3): Vec3 => {
      const dx = v.x - pivot.x
      const dz = v.z - pivot.z
      return new Vec3(pivot.x + dx * Math.cos(a) + dz * Math.sin(a), v.y, pivot.z + dz * Math.cos(a) - dx * Math.sin(a))
    }
    // по высоте: смотришь вверх — глаз опускается по дуге вокруг точки, кадр задирается
    const e = rotY(eye)
    {
      const dx = e.x - pivot.x
      const dz = e.z - pivot.z
      const flat = Math.hypot(dx, dz) || 1
      const len = Math.hypot(flat, e.y - pivot.y)
      const elev = Math.atan2(e.y - pivot.y, flat) - this.lookPitch * LOOK_ORBIT_PITCH * rad
      const h = Math.cos(elev) * len
      e.x = pivot.x + (dx / flat) * h
      e.z = pivot.z + (dz / flat) * h
      e.y = pivot.y + Math.sin(elev) * len
    }
    const t0 = rotY(target)
    // взгляд чуть ведёт в сторону осмотра: поворот цели вокруг глаза
    const dx = t0.x - e.x
    const dy = t0.y - e.y
    const dz = t0.z - e.z
    const flat = Math.hypot(dx, dz)
    const len = Math.hypot(flat, dy)
    const yaw = Math.atan2(dx, dz) - this.lookYaw * LOOK_GAZE * rad
    const elev = Math.atan2(dy, flat) + this.lookPitch * (1 - LOOK_ORBIT_PITCH) * rad
    const h = Math.cos(elev) * len
    const t = new Vec3(e.x + Math.sin(yaw) * h, e.y + Math.sin(elev) * len, e.z + Math.cos(yaw) * h)
    return { eye: e, target: t }
  }
}
