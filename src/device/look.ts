// Осмотр на привале (#38): пишет signal `look` (градусы от плана камеры; yaw > 0 — вправо, pitch > 0 —
// вверх). Камера по нему облетает героя с костром (`scene/camera.ts`) — они всегда в кадре. Два
// источника складываются:
// - наклон телефона — `device.motion.attitude` относительно «ноля». «Ноль» снимается, когда руки уже
//   успокоились (SETTLE), и потом медленно подтягивается за телефоном (RECENTER): наклонил — ракурс
//   сменился, держишь так — он сам плавно возвращается к плану; поменял позу — взгляд не застревает у
//   края. Возле предела — мягкое насыщение, без упора. Ориентация заперта в landscape (`boot.ts`):
//   мировой кадр attitude уже учитывает поворот экрана, а «вперёд» телефона (−Z) от ориентации не
//   зависит — пересчёта осей не нужно;
// - свайп (где датчиков нет — единственный): мир тянется за пальцем, после отпускания взгляд
//   держится миг и плавно возвращается к плану. Жест распознаёт `touch.ts`, сюда — только смещение.
// Вне привала `look` = 0. Камера сама сглаживает и ограничивает.
// Логи: `[evt] look source=motion|swipe` (первый привал), `[evt] look yaw=… pitch=…` (сдвиг ≥ 8° от
// прошлой записи), `[evt] look release yaw=… pitch=…` (палец отпущен), `[evt] look center`.
import { evt } from "../core/events"
import { LOOK_LIMIT, look, mode } from "../core/state"

const SWIPE_DEG_PER_PX = 0.22 // предел ±20° ≈ 90 pt пальцем (в ландшафте 844 pt — около десятой части ширины)
const RELEASE_HOLD = 0.35 // с — после отпускания взгляд ещё держится
const RETURN_RATE = 2.2 // 1/с — потом плавно уходит к плану (~1,5 с)
const SETTLE = 1.1 // с — от «взял» до снятия «ноля» датчика: герой садится, рука уже не несёт телефон
const RECENTER = 0.3 // 1/с — «ноль» догоняет телефон (~3 с): удержанный наклон плавно уходит в план
const MOTION_GAIN = 0.9 // наклон телефона на 1° → осмотр на 0,9°
const DEADZONE = 1.5 // ° — дрожь руки не качает камеру
const LOG_STEP = 8 // ° — как часто писать `look yaw=…`

const clamp = (v: number, lim: number): number => Math.max(-lim, Math.min(lim, v))
const deg = (rad: number): number => (rad * 180) / Math.PI
const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180
const dead = (v: number): number => (Math.abs(v) <= DEADZONE ? 0 : v - Math.sign(v) * DEADZONE)
/** Мягкий предел: в середине — как есть, к краю плавно насыщается до ±lim. */
const soft = (v: number, lim: number): number => lim * Math.tanh(v / lim)

// свайп: смещение от `touch.ts`
let swiping = false
let swipeFrom = { yaw: 0, pitch: 0 } // смещение в начале жеста — новый свайп продолжает с места
let swipe = { yaw: 0, pitch: 0 }
let released = 0 // с с момента отпускания

/** Палец сдвинулся на (dx, dy) pt от точки касания. Вызывает `touch.ts`, только на привале. */
export const swipeLook = (dx: number, dy: number): void => {
  if (!swiping) {
    swiping = true
    swipeFrom = { ...swipe }
  }
  swipe = {
    yaw: clamp(swipeFrom.yaw - dx * SWIPE_DEG_PER_PX, LOOK_LIMIT.yaw),
    pitch: clamp(swipeFrom.pitch + dy * SWIPE_DEG_PER_PX, LOOK_LIMIT.pitch),
  }
}

/** Палец отпущен (или жест отобран системой). */
export const endSwipeLook = (): void => {
  if (!swiping) return
  swiping = false
  released = 0
  evt("look", `release yaw=${Math.round(swipe.yaw)} pitch=${Math.round(swipe.pitch)}`)
}

/** Направление «вперёд» телефона (−Z камеры) → рыскание и тангаж, градусы. */
const aim = (q: Quat): { yaw: number; pitch: number; flat: boolean } => {
  const f = q.rotateVec3([0, 0, -1])
  const y = Math.max(-1, Math.min(1, f.y))
  return { yaw: deg(Math.atan2(f.x, -f.z)), pitch: deg(Math.asin(y)), flat: Math.abs(y) > 0.94 }
}

export class Look extends System<"look"> {
  private source: "motion" | "swipe" | "" = ""
  private inCamp = -1 // с на этом привале; −1 — не на привале
  private base: { yaw: number; pitch: number } | null = null
  private motion = { yaw: 0, pitch: 0 }
  private logged = { yaw: 0, pitch: 0 }
  private dt = 0

  update(dt: number): void {
    this.dt = dt
    if (mode.value !== "camp") {
      if (this.inCamp >= 0) this.leave()
      return
    }
    if (this.inCamp < 0) this.enter()
    this.inCamp += dt

    if (this.source === "motion") this.readMotion()

    if (!swiping && (swipe.yaw !== 0 || swipe.pitch !== 0)) {
      released += dt
      if (released > RELEASE_HOLD) {
        const k = Math.exp(-RETURN_RATE * dt)
        swipe = { yaw: swipe.yaw * k, pitch: swipe.pitch * k }
        if (Math.abs(swipe.yaw) < 0.3 && Math.abs(swipe.pitch) < 0.3) swipe = { yaw: 0, pitch: 0 }
      }
    }

    this.write({
      yaw: clamp(this.motion.yaw + swipe.yaw, LOOK_LIMIT.yaw),
      pitch: clamp(this.motion.pitch + swipe.pitch, LOOK_LIMIT.pitch),
    })
  }

  private enter(): void {
    this.inCamp = 0
    this.base = null
    this.motion = { yaw: 0, pitch: 0 }
    if (this.source) return
    const m = device.motion
    if (!m.available) {
      this.source = "swipe"
      evt("look", "source=swipe")
      return
    }
    this.source = "swipe" // пока датчик не ответил — свайп
    // датчик не гасим: он понадобится и детектору «взял / положил» (#24); 30 Гц — экономно
    const started = m.enabled ? Promise.resolve(true) : m.start({ interval: 1 / 30 })
    void started.then((ok) => {
      this.source = ok ? "motion" : "swipe"
      evt("look", `source=${this.source}`)
    })
  }

  private leave(): void {
    this.inCamp = -1
    this.base = null
    this.motion = { yaw: 0, pitch: 0 }
    swiping = false
    swipe = { yaw: 0, pitch: 0 }
    this.write({ yaw: 0, pitch: 0 })
  }

  private readMotion(): void {
    if (this.inCamp < SETTLE) return
    const a = aim(device.motion.attitude)
    if (!this.base) {
      this.base = { yaw: a.yaw, pitch: a.pitch }
      return
    }
    const b = this.base
    // смотрит почти отвесно — рыскание не определено: «ноль» по рысканию не трогаем
    if (!a.flat) b.yaw = wrapDeg(b.yaw + wrapDeg(a.yaw - b.yaw) * (1 - Math.exp(-RECENTER * this.dt)))
    b.pitch += (a.pitch - b.pitch) * (1 - Math.exp(-RECENTER * this.dt))
    const yaw = a.flat ? this.motion.yaw : soft(dead(wrapDeg(a.yaw - b.yaw)) * MOTION_GAIN, LOOK_LIMIT.yaw)
    const pitch = soft(dead(a.pitch - b.pitch) * MOTION_GAIN, LOOK_LIMIT.pitch)
    this.motion = { yaw, pitch }
  }

  private write(next: { yaw: number; pitch: number }): void {
    const cur = look.peek()
    if (Math.abs(cur.yaw - next.yaw) < 0.05 && Math.abs(cur.pitch - next.pitch) < 0.05) return
    look.value = next
    const l = this.logged
    if (next.yaw === 0 && next.pitch === 0) {
      if (l.yaw !== 0 || l.pitch !== 0) evt("look", "center")
      this.logged = { yaw: 0, pitch: 0 }
    } else if (Math.abs(next.yaw - l.yaw) >= LOG_STEP || Math.abs(next.pitch - l.pitch) >= LOG_STEP) {
      evt("look", `yaw=${Math.round(next.yaw)} pitch=${Math.round(next.pitch)}`)
      this.logged = { ...next }
    }
  }
}
