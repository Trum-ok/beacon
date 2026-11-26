// Герой. Заглушка до модели (#25): капсула с рюкзаком идёт по тропе в «идёт»; на «привале»
// останавливается, отходит к костру сбоку от тропы и садится лицом к огню; с привала — встаёт,
// возвращается на тропу и идёт дальше. Передумали на полпути — плавно разворачивается, без телепорта.
// Только трансформы: плавный старт/остановка, покачивание шага, дыхание на месте, поворот.
// Контракт: Hero — единственный, кто пишет `distance`, и только на тропе (пока отходит к костру и
// возвращается — путь стоит); отдаёт `position` / `heading` / `pace` / `sitting` камере; зажигает и
// гасит костёр (`camp.ts`) — он знает, где остановится.
// Позиция — только через `trailPoint` / `trailDirection` / `groundHeight` (настоящая тропа — #16).
// Логи для тестов: `[evt] hero go d=… [camp=+…]`, `[evt] hero stop d=…`, `[evt] hero m=10` (каждые
// 10 м); привал (n — номер привала за запуск): `[evt] hero leave n=1 d=…` (сошёл к костру),
// `[evt] hero sit n=1 in=1.20s`, `[evt] hero stand n=1`, `[evt] hero back n=1` (вернулся на тропу);
// `in=` — реальные секунды от «взял» (у `stop` тоже). Сел — `bus` "sit" (true), начал вставать — false.
// Привал откликается сразу: ускорение ×10–×60 двигает только шаг по тропе — остановка, отход и
// посадка идут в реальном времени, «взял» → стоит за STOP_TIME, сидит за ~1,3 с.
// Ветку бросает человек (из-под края кадра, «из руки»); герой откликается на вспышку (`bus "flare"`):
// отшатывается от пламени, подпрыгивает и снова тянется к огню (STARTLE). Отклик непрерывный: новая
// вспышка посреди прошлой не сбрасывает позу, а добирает её (и всё слабее — привыкает к частым веткам).
import { clock, speed } from "../core/clock"
import { bus, evt, type Mode } from "../core/events"
import { distance, mode } from "../core/state"
import { Campfire, campSpot, type CampSpot } from "./camp"
import { groundHeight, onOriginShift, trailDirection, trailPoint } from "./trail"

/** Скорость шага, м/с игрового времени (≈ 4 км/ч — спокойным шагом). */
export const WALK_SPEED = 1.1

const HEIGHT = 1.4 // м, капсула от земли до макушки
const RADIUS = 0.3

const START_TIME = 0.8 // с (реальные) — разгон с места до шага
const STOP_TIME = 0.35 // с (реальные, без ускорения) — остановка
const TURN_RATE = 4 // 1/с — как быстро поворот догоняет цель
const TURN_RATE_CAMP = 8 // 1/с — у костра поворачивается живее: отклик на «взял» должен читаться
const TURN_EARLY = 0.7 // доля шага — на остановке ниже неё уже поворачивается к сиденью
const LOOK_AHEAD = 1.5 // м — смотрит чуть вперёд по тропе, поворот начинается заранее
const STEP_HZ = 0.9 // шагов-пар в секунду (≈ 1.8 шага/с)
const BOB = 0.05 // м — подпрыгивание на каждом шаге
const ROLL = 4 // ° — покачивание с ноги на ногу
const LEAN = 6 // ° — наклон вперёд на ходу
const SQUASH = 0.035 // доля — сжатие-растяжение в шаге
const BREATH = 0.015 // доля — дыхание на месте
const MARK = 10 // м — шаг лога `hero m=`

// привал — в реальном времени: ускорение ×60 двигает путь, а не то, как он садится у огня
const AWAY_SPEED = 1.3 // м/с — шаг к костру и обратно
const AWAY_EASE = 0.3 // м — у цели шаг замедляется
const STRIDE_TIME = 0.15 // с — разгон/остановка шага на отходе
const SIT_TIME = 0.45 // с — сесть / встать
const SIT_REACH = 0.35 // м — начинает садиться, не дойдя до сиденья столько (садится «с шага»)
const SIT_FACING = 25 // ° — садится, только когда повернулся к огню
const SIT_DROP = 0.4 // доля высоты, на которую «оседает» капсула
const SIT_LEAN = 9 // ° — сидя чуть тянется к огню
const STARTLE_TIME = 1.1 // с — отклик на вспышку от ветки
const STARTLE_LEAN = 16 // ° — отшатывается назад
const STARTLE_HOP = 0.06 // м — и подпрыгивает
const STARTLE_UP = 14 // 1/с — как быстро отшатывается (рывок, но без скачка позы)
const STARTLE_DOWN = 5 // 1/с — как мягко поза идёт за спадом

const COLORS = {
  body: "#f2784b",
  eye: "#2b2320",
  pack: "#f4b942",
  flap: "#e08a3c",
  roll: "#3d9a8b",
}

const smoothstep = (g: number): number => g * g * (3 - 2 * g)
const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180
/** Угол поворота вокруг Y (°), при котором «перёд» героя (−Z) смотрит вдоль `dir`. */
const yawOf = (dir: Vec3): number => (Math.atan2(-dir.x, -dir.z) * 180) / Math.PI
const onGround = (x: number, z: number): Vec3 => new Vec3(x, groundHeight(x, z), z)

export class Hero extends System<"hero"> {
  /** Рост и осадка сидя — для камеры (где макушка на экране). */
  static readonly HEIGHT = HEIGHT
  static readonly SIT_DROP = SIT_DROP

  private root!: Node // у ног, поворот
  private rig!: Node // покачивание, наклон, дыхание, посадка (опора — у ног)
  private pack!: Node

  private gait = 0 // 0 — стоит, 1 — идёт по тропе полным шагом; меняется линейно, скорость — smoothstep
  private yaw = 0 // °, сглаженный
  private phase = 0 // фаза шага, рад
  private time = 0 // реальные секунды, для дыхания
  private moving = false // идёт по тропе (в т.ч. разгон/остановка)
  private stoppedAt: number | null = null
  private lastMark = 0
  private prevMode: Mode = "start"
  private pos = new Vec3(0, 0, 0)

  // привал: прямой отрезок от `anchor` (где сошёл с тропы) до `spot.seat`
  private spot: CampSpot | null = null
  private anchor = new Vec3(0, 0, 0)
  private away = 0 // м пройдено от тропы к сиденью
  private dir = 0 // куда шагает по отрезку: +1 к сиденью, −1 к тропе, 0 — стоит
  private stride = 0 // 0..1 — сила шага на отрезке (для покачивания и скорости)
  private sit = 0 // 0 — стоит, 1 — сидит (линейно; поза — smoothstep)
  private seated = false
  private unshift: (() => void) | null = null
  private camps = 0 // сколько раз за запуск сходил к костру — номер в логах привала
  private wantCamp = false // режим «привал» (телефон в руках)
  private campAt = 0 // this.time, когда взяли телефон — для `in=` в логах
  private startle = 0 // 1 → 0 — сила отклика на вспышку (спадает линейно)
  private jolt = 0 // показанный отклик: догоняет `startle` быстро вверх, мягко вниз
  private offFlare: (() => void) | null = null

  onAttach(): void {
    const lit = (color: string) => Material.lit({ color, roughness: 0.7 })
    this.root = new Node()
    this.root.name = "hero"
    this.rig = new Node()
    this.rig.name = "hero-rig"
    const body = Mesh.capsule({
      name: "hero-body",
      radius: RADIUS,
      length: HEIGHT - 2 * RADIUS,
      position: [0, HEIGHT / 2, 0],
      material: lit(COLORS.body),
      castShadows: true,
    })
    const eye = (x: number) =>
      Mesh.sphere({ radius: 0.045, position: [x, 1.13, -0.27], material: lit(COLORS.eye) })
    this.pack = new Node()
    this.pack.name = "hero-pack"
    this.pack.position = [0, 0.82, 0.33]
    this.pack.add(
      Mesh.box({ size: [0.44, 0.5, 0.26], material: lit(COLORS.pack), castShadows: true }),
      Mesh.box({ size: [0.46, 0.16, 0.28], position: [0, 0.18, 0.005], material: lit(COLORS.flap) }),
      Mesh.cylinder({
        radius: 0.1,
        position: [0, 0.34, 0.02],
        eulerAngles: [0, 0, 90],
        scale: [1, 0.56, 1],
        material: lit(COLORS.roll),
        castShadows: true,
      }),
    )
    this.rig.add(body, eye(-0.1), eye(0.1), this.pack)
    this.root.add(this.rig)
    this.scene.add(this.root)

    // плавающий центр мира (#16): всё, что хранится в координатах сцены, сдвинуть вместе с ним
    this.unshift = onOriginShift((dx, dz) => {
      const by = (v: Vec3) => new Vec3(v.x + dx, v.y, v.z + dz)
      this.anchor = by(this.anchor)
      this.pos = by(this.pos)
      const s = this.spot
      if (s) this.spot = { d: s.d, anchor: by(s.anchor), seat: by(s.seat), fire: by(s.fire) }
    })

    this.offFlare = bus.on("flare", () => {
      // уже отшатнулся — добирает меньше: на частые ветки не дёргается, а держится чуть назад
      if (this.seated) this.startle = Math.max(this.startle, 1 - 0.45 * this.jolt)
    })

    this.yaw = yawOf(trailDirection(distance.value + LOOK_AHEAD))
    this.prevMode = mode.value
    this.lastMark = Math.floor(distance.value / MARK)
    this.place(0)
  }

  onDetach(): void {
    this.unshift?.()
    this.offFlare?.()
  }

  /** Где герой сейчас (у ног), мировые координаты; высота — по земле. На привале — у костра. */
  get position(): Vec3 { return new Vec3(this.pos) }

  /** Куда смотрит герой (сглаженный поворот), единичный вектор в плоскости XZ. */
  get heading(): Vec3 {
    const r = (this.yaw * Math.PI) / 180
    return new Vec3(-Math.sin(r), 0, -Math.cos(r))
  }

  /** 0 — стоит, 1 — идёт полным шагом (между — разгон/остановка). Для камеры и звука шагов. */
  get pace(): number { return Math.max(smoothstep(this.gait), this.stride) }

  /** 0 — стоит, 1 — сидит у костра (между — садится / встаёт). Для камеры. */
  get sitting(): number { return smoothstep(this.sit) }

  update(dt: number): void {
    // dt — реальные секунды кадра (плавность — в реальном времени); путь — в игровом `clock.dt`
    this.time += dt
    this.startle = Math.max(0, this.startle - dt / STARTLE_TIME)
    const want = this.startle * this.startle * (3 - 2 * this.startle)
    this.jolt += (want - this.jolt) * (1 - Math.exp(-(want > this.jolt ? STARTLE_UP : STARTLE_DOWN) * dt))
    const m = mode.value
    if (m !== this.prevMode) this.onMode(m, this.prevMode)
    this.prevMode = m
    this.wantCamp = m === "camp" || m === "finish" // финиш — лагерь: тот же костёр, что на привале

    // 1. тропа: идёт, только когда стоит на ней (не сидит и не у костра)
    const walking = m === "walk" && this.away === 0 && this.sit === 0
    if (walking && !this.moving) this.onGo()
    const was = this.moving
    this.gait = walking
      ? Math.min(1, this.gait + dt / START_TIME)
      : Math.max(0, this.gait - dt / STOP_TIME)
    this.moving = walking || this.gait > 0
    if (was && !this.moving) this.onStop()

    const gaitPace = smoothstep(this.gait)
    if (gaitPace > 0) {
      // ускорение — только пока идёт по тропе; остановку (взял / «Закончить») — в реальном времени,
      // иначе на ×60 он проходит ещё ~20 м и в кадре не видно, что человек взял телефон
      distance.value += WALK_SPEED * gaitPace * (walking ? clock.dt : dt)
      const mark = Math.floor(distance.value / MARK)
      if (mark > this.lastMark) {
        this.lastMark = mark
        evt("hero", `m=${mark * MARK}`)
      }
    }

    // 2. привал: остановился → к сиденью → сесть; положили телефон → встать → назад на тропу
    this.camp(this.wantCamp, dt)

    // на ускорении ноги семенят чаще, но не в 60 раз; остановка и шаг к костру — обычные
    const pace = this.pace
    const hurry = walking && gaitPace >= this.stride ? Math.min(2, Math.sqrt(speed.value)) : 1
    if (pace > 0) this.phase += dt * 2 * Math.PI * STEP_HZ * hurry * pace
    this.place(dt)
  }

  private onMode(to: Mode, from: Mode): void {
    const fire = this.scene.get(Campfire)
    if (to === "camp" || to === "finish") {
      this.campAt = this.time
      if (!this.spot || this.atTrail()) {
        // костёр — сразу, там, где герой остановится: при линейном спаде gait путь до остановки —
        // v · STOP_TIME · (g³ − g⁴/2) (интеграл smoothstep; ускорение на остановку не действует)
        const g = this.gait
        const ahead = WALK_SPEED * STOP_TIME * (g * g * g - (g * g * g * g) / 2)
        this.spot = campSpot(distance.value + ahead)
      }
      fire?.ignite(this.spot)
    } else if (from === "camp" || from === "finish") {
      fire?.douse()
    }
    if (to === "start") {
      // «Ещё путь» из лагеря (и прежний сброс с тропы): с тропы — останавливается (Game дописывает, где встал);
      // от костра — сразу на тропу (под онбордингом), костра нет
      this.spot = null
      this.away = 0
      this.dir = 0
      this.stride = 0
      this.sit = 0
      if (this.seated) bus.emit("sit", false)
      this.seated = false
      fire?.clear()
    }
  }

  /** Стоит на тропе (не сошёл к костру и не сидит). */
  private atTrail(): boolean { return this.away === 0 && this.sit === 0 && this.dir === 0 }

  /** Отрезок тропа ⇄ сиденье и посадка; `distance` здесь не меняется. */
  private camp(wantCamp: boolean, dt: number): void {
    if (!this.spot) return

    let dir = 0
    if (wantCamp && !this.moving) {
      if (this.atTrail()) {
        // остановился на тропе — сходит отсюда
        this.anchor = onGround(this.pos.x, this.pos.z)
        this.camps++
        evt("hero", `leave n=${this.camps} d=${distance.value.toFixed(2)}`)
      }
      const left = this.legLength() - this.away
      if (left > 0) dir = 1
      if (left <= SIT_REACH) this.sitDown(dt)
    } else if (!wantCamp) {
      if (this.sit > 0) this.standUp(dt)
      else if (this.away > 0) dir = -1
    }
    this.dir = dir

    // шаг: разгон и остановка, у цели — замедление; сначала развернуться (без «лунной походки»)
    const left = dir > 0 ? this.legLength() - this.away : this.away
    const want = dir === 0 ? 0 : Math.max(0.3, Math.min(1, left / AWAY_EASE))
    this.stride = this.stride < want
      ? Math.min(want, this.stride + dt / STRIDE_TIME)
      : Math.max(want, this.stride - dt / STRIDE_TIME)
    if (dir !== 0) {
      const facing = Math.max(0, Math.cos((this.yawError() * Math.PI) / 180))
      const l = this.legLength()
      this.away = Math.min(l, Math.max(0, this.away + dir * AWAY_SPEED * this.stride * facing * dt))
      if (dir < 0 && this.away === 0) {
        this.dir = 0
        this.stride = 0
        evt("hero", `back n=${this.camps}`)
      }
    }
  }

  private legLength(): number {
    const s = this.spot
    return s ? Math.hypot(s.seat.x - this.anchor.x, s.seat.z - this.anchor.z) : 0
  }

  private sitDown(dt: number): void {
    if (Math.abs(this.yawError()) > SIT_FACING) return
    this.sit = Math.min(1, this.sit + dt / SIT_TIME)
    if (this.sit === 1 && !this.seated) {
      this.seated = true
      evt("hero", `sit n=${this.camps}${this.since()}`)
      bus.emit("sit", true)
    }
  }

  private standUp(dt: number): void {
    if (this.seated || this.sit === 1) {
      evt("hero", `stand n=${this.camps}`)
      bus.emit("sit", false)
    }
    this.seated = false
    this.sit = Math.max(0, this.sit - dt / SIT_TIME)
  }

  /** Куда герою сейчас надо смотреть (°). */
  private targetYaw(): number {
    const s = this.spot
    if (s && this.dir !== 0) {
      const dx = s.seat.x - this.anchor.x
      const dz = s.seat.z - this.anchor.z
      return yawOf(new Vec3(dx * this.dir, 0, dz * this.dir))
    }
    if (s && (this.away > 0 || this.sit > 0)) {
      return yawOf(new Vec3(s.fire.x - s.seat.x, 0, s.fire.z - s.seat.z))
    }
    if (s && this.wantCamp && smoothstep(this.gait) < TURN_EARLY) {
      // останавливается и уже поворачивается к месту у огня
      return yawOf(new Vec3(s.seat.x - this.pos.x, 0, s.seat.z - this.pos.z))
    }
    return yawOf(trailDirection(distance.value + LOOK_AHEAD))
  }

  private yawError(): number { return wrapDeg(this.targetYaw() - this.yaw) }

  private onGo(): void {
    const d = distance.value.toFixed(2)
    const rest = this.stoppedAt === null ? "" : ` camp=+${(distance.value - this.stoppedAt).toFixed(2)}`
    this.stoppedAt = null
    evt("hero", `go d=${d}${rest}`)
  }

  private onStop(): void {
    this.stoppedAt = distance.value
    evt("hero", `stop d=${distance.value.toFixed(2)}${this.since()}`)
  }

  /** ` in=0.35s` — реальные секунды от «взял»; вне привала пусто. */
  private since(): string {
    return this.wantCamp ? ` in=${(this.time - this.campAt).toFixed(2)}s` : ""
  }

  private place(dt: number): void {
    const s = this.spot
    const len = this.legLength()
    if (s && this.away > 0 && len > 0) {
      const k = this.away / len
      this.pos = onGround(
        this.anchor.x + (s.seat.x - this.anchor.x) * k,
        this.anchor.z + (s.seat.z - this.anchor.z) * k,
      )
    } else {
      const p = trailPoint(distance.value)
      this.pos = onGround(p.x, p.z)
    }
    const p = this.pos
    this.root.position = [p.x, p.y, p.z]

    const rate = this.wantCamp || !this.atTrail() ? TURN_RATE_CAMP : TURN_RATE
    this.yaw = wrapDeg(this.yaw + this.yawError() * (1 - Math.exp(-rate * dt)))
    this.root.quaternion = Quat.fromEuler(0, this.yaw, 0)

    const pace = this.pace
    const sit = smoothstep(this.sit)
    const step = Math.abs(Math.sin(this.phase)) // 0 — опора на две ноги, 1 — середина шага
    // сидя дышит глубже и медленнее
    const breath = Math.sin(this.time * (1.7 - 0.5 * sit)) * BREATH * (1 - pace) * (1 + sit)
    // сидя: ниже и шире (заглушка позы «по-турецки»), чуть тянется к огню
    const sy = (1 - SIT_DROP * sit) * (1 + (step - 0.5) * 2 * SQUASH * pace + breath)
    const side = 1 / Math.sqrt(sy) // объём сохраняется
    // вспышка: быстро назад и вверх, потом плавно обратно к огню
    const jolt = this.jolt
    this.rig.position = [0, BOB * step * pace + STARTLE_HOP * jolt, 0]
    this.rig.quaternion = Quat.fromEuler(-LEAN * pace - SIT_LEAN * sit + STARTLE_LEAN * jolt, 0, ROLL * Math.sin(this.phase) * pace)
    this.rig.scale = [side, sy * (1 + 0.06 * jolt), side]
    // рюкзак чуть запаздывает за телом
    this.pack.position = [0, 0.82 + 0.025 * Math.sin(2 * this.phase - 0.9) * pace, 0.33]
  }
}
