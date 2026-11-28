// Цели немых подсказок на экране: какую лодку осветить, где ворота гавани и по какому фонарю сигнала
// тапнуть. Что подсказывать, решает `ui/coach.ts` (`coach`); здесь — только где это на экране: мировая
// точка → logical px через линзу камеры. Единственный писатель `marks`.
import { coach, marks, spot, type ScreenMark } from "../core/state"
import { GATE } from "./bay"
import { boatsNow, Ships } from "./ships"

/** м над водой: верх стрелки над воротами (над лодкой — `boatsNow[].mast` × масштаб, у шхуны выше). */
const GATE_TOP = 2.2

const NONE = { ship: null, gate: null, signal: null }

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
    const toScreen = (x: number, y: number, z: number): [number, number] => {
      const p = lens.transformPoint([x, y, z])
      return [Math.round(((p.x + 1) / 2) * w), Math.round(((1 - p.y) / 2) * h)]
    }

    let ship: ScreenMark | null = null
    if (c.ship) {
      let b = boatsNow.find((o) => o.id === this.target && o.state === "lost")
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
        const [x, y] = toScreen(b.x, b.y, b.z)
        const [, top] = toScreen(b.x, b.y + b.mast * b.scale, b.z)
        ship = { x, y, top }
      }
    } else this.target = -1

    let gate: ScreenMark | null = null
    if (c.harbor) {
      const [x, y] = toScreen(GATE.x, 0, GATE.z)
      const [, top] = toScreen(GATE.x, GATE_TOP, GATE.z)
      gate = { x, y, top }
    }

    // сигнал: `y` — фонарь (туда стучит палец), `top` — тоже фонарь
    let signal: ScreenMark | null = null
    if (c.tap) {
      const b = boatsNow.find((o) => o.id === this.caller && o.signal) ?? boatsNow.find((o) => o.signal)
      this.caller = b ? b.id : -1
      if (b) {
        const [x, y] = toScreen(b.x, b.lantern, b.z)
        signal = { x, y, top: y }
      }
    } else this.caller = -1

    const was = marks.value
    const same = (a: ScreenMark | null, b: ScreenMark | null): boolean =>
      a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.top === b.top)
    if (!same(was.ship, ship) || !same(was.gate, gate) || !same(was.signal, signal)) marks.value = { ship, gate, signal }
  }
}
