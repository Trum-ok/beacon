// Цели немых подсказок на экране: какую лодку осветить, где ворота гавани и по какому фонарю сигнала
// тапнуть. Что подсказывать, решает `ui/coach.ts` (`coach`); здесь — только где это на экране: мировая
// точка → logical px через линзу камеры. Единственный писатель `marks`.
import { coach, marks, spot, type ScreenMark } from "../core/state"
import { GATE } from "./bay"
import { boatsNow, Ships } from "./ships"

/** м над водой: верх стрелки над воротами (над лодкой — `boatsNow[].mast` × масштаб, у шхуны выше). */
const GATE_TOP = 2.2

const NONE = { ship: null, gate: null, signal: null }

/** Та же точка на экране, что `lens.transformPoint` (с делением на w), — без Vec3 на вызов. */
const clipW = (a: ArrayLike<number>, x: number, y: number, z: number): number => a[3] * x + a[7] * y + a[11] * z + a[15] || 1
const screenX = (a: ArrayLike<number>, x: number, y: number, z: number, w: number): number =>
  Math.round((((a[0] * x + a[4] * y + a[8] * z + a[12]) / clipW(a, x, y, z) + 1) / 2) * w)
const screenY = (a: ArrayLike<number>, x: number, y: number, z: number, h: number): number =>
  Math.round(((1 - (a[1] * x + a[5] * y + a[9] * z + a[13]) / clipW(a, x, y, z)) / 2) * h)

/** Метка `m` уже такая (или обеих нет). */
const same = (m: ScreenMark | null, has: boolean, x: number, y: number, top: number): boolean =>
  has ? !!m && m.x === x && m.y === y && m.top === top : !m

/** Ставит `marks` по `coach`: лодка — потерянная, ближайшая к пятну; ворота — `GATE`; сигнал — фонарь
 *  мигающей лодки. Подключает `src/boot.ts` после `Ships`. */
export class Marks extends System<"marks"> {
  static after = [Ships]
  /** Лодка-цель держится, пока потеряна, — стрелка не прыгает между лодками. */
  private target = -1
  /** Так же держится лодка-сигнал, пока мигает. */
  private caller = -1

  update(): void {
    const c = coach.value
    if (!c.ship && !c.harbor && !c.tap) {
      this.target = this.caller = -1
      if (marks.value.ship || marks.value.gate || marks.value.signal) marks.value = NONE
      return
    }
    const cam = this.scene.camera
    const [w, h] = cam.displaySize
    if (!(w > 0 && h > 0)) return
    const lens = Mat4.perspective((cam.fov * Math.PI) / 180, w / h, cam.near, cam.far).mul(cam.worldMatrix.invert())
    const L = lens.m

    // экранные точки — в поля, объекты меток создаются только при перемене
    let hasShip = false
    let sx = 0, sy = 0, st = 0
    if (c.ship) {
      let b: (typeof boatsNow)[number] | undefined
      for (const o of boatsNow)
        if (o.id === this.target && o.state === "lost") {
          b = o
          break
        }
      if (!b) {
        const s = spot.value
        let best = Infinity
        for (const o of boatsNow) {
          if (o.state !== "lost") continue
          const d = Math.hypot(o.x - s.x, o.z - s.z)
          if (d < best) {
            best = d
            b = o
          }
        }
      }
      this.target = b ? b.id : -1
      if (b) {
        hasShip = true
        sx = screenX(L, b.x, b.y, b.z, w)
        sy = screenY(L, b.x, b.y, b.z, h)
        st = screenY(L, b.x, b.y + b.mast * b.scale, b.z, h)
      }
    } else this.target = -1

    const hasGate = c.harbor
    const gx = hasGate ? screenX(L, GATE.x, 0, GATE.z, w) : 0
    const gy = hasGate ? screenY(L, GATE.x, 0, GATE.z, h) : 0
    const gt = hasGate ? screenY(L, GATE.x, GATE_TOP, GATE.z, h) : 0

    // сигнал: `y` — фонарь (туда стучит палец), `top` — тоже фонарь
    let hasSig = false
    let cx = 0, cy = 0
    if (c.tap) {
      let b: (typeof boatsNow)[number] | undefined
      for (const o of boatsNow)
        if (o.id === this.caller && o.signal) {
          b = o
          break
        }
      if (!b)
        for (const o of boatsNow)
          if (o.signal) {
            b = o
            break
          }
      this.caller = b ? b.id : -1
      if (b) {
        hasSig = true
        cx = screenX(L, b.x, b.lantern, b.z, w)
        cy = screenY(L, b.x, b.lantern, b.z, h)
      }
    } else this.caller = -1

    const was = marks.value
    if (!same(was.ship, hasShip, sx, sy, st) || !same(was.gate, !!hasGate, gx, gy, gt) || !same(was.signal, hasSig, cx, cy, cy))
      marks.value = {
        ship: hasShip ? { x: sx, y: sy, top: st } : null,
        gate: hasGate ? { x: gx, y: gy, top: gt } : null,
        signal: hasSig ? { x: cx, y: cy, top: cy } : null,
      }
  }
}
