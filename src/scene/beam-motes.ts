// Взвесь в луче: редкие тёплые пылинки / морось, медленно плывущие в конусе света, как в настоящем
// прожекторе, — лучу объём. Одни `Particles` (`blend: "add"`, точки): эмиттер — конус в локальных осях
// узла, узел стоит в фонаре и смотрит осью +Y вдоль луча («фонарь → `beamAt()`»), поэтому пылинки
// рождаются и живут только внутри конуса и вне луча не видны. Тихо и туман — во всю силу (в тумане гуще),
// в дождь редеют (там `rain-beam` в `weather.ts`), на рассвете и при погашенном фонаре — нет.
// Только картинка: механику не трогает.
import { LAMP, beamBright, beamRadius } from "../core/controls"
import { bus } from "../core/events"
import { daylight, lamp, seed, weather } from "../core/state"
import { beamAt } from "./beam"
import { beamBlock } from "./beam-block"
import { fogVeil } from "./world"

const MOTES = {
  /** Пылинок в секунду при полном луче в тихо; в тумане ×(1 + `fogMore`). Редкие искорки: при 75 луч
   *  читался пыльной комнатой, а не свежим ночным воздухом. */
  rate: 16,
  /** В тумане чуть гуще, не вдвое: гуще и белее — читалось снегом. */
  fogMore: 0.25,
  max: 100,
  /** Живёт, с: за жизнь проплывает доли метра — медленно. */
  life: { min: 2.6, max: 4.2 },
  /** Диаметр, м: камера в 1,5 м над фонарём — ближние пылинки крупнее, дальние — искры. */
  size: { min: 0.03, max: 0.07 },
  /** Цвет лампы (`#ffd890`), не белый: белые точки в тумане похожи на снег. */
  rgb: [255, 216, 144],
  emissive: 1.3,
  /** Не ближе, м по оси от фонаря: у самой камеры точка расплылась бы в кляксу. */
  start: 4.5,
  /** Доля видимого радиуса конуса: пылинки — в ярком ядре, не у мягкого края. */
  core: 0.7,
  /** Радиус конуса у фонаря, м (как `lensRadius` в `beam.ts`). */
  lens: 0.35,
  /** Дождь гасит взвесь: при `weather.rain` ≥ `rainOff` её нет (капли в луче — `rain-beam`). */
  rainOff: 0.6,
}

const AIM: [number, number, number] = [0, 0, 0]
const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")

/** Пылинки в луче. Читает `beamAt()`, `lamp`, `weather`, `daylight`; ничего не пишет. Подключает `src/boot.ts`. */
export class BeamMotes extends System<"beam-motes"> {
  private p!: Particles
  private shapeKey = -1
  private rateKey = -1
  private lightKey = -1

  protected onAttach(): void {
    this.p = new Particles({
      render: "point",
      blend: "add",
      soft: true,
      emissive: MOTES.emissive,
      color: "#ffd890",
      size: MOTES.size,
      // мерцание: яркость скачет по жизни (каждая остановка — своя случайная), края — плавно
      opacity: curve(1)
        .from(0)
        .via(0.2, { min: 0.5, max: 1 })
        .via(0.4, { min: 0.15, max: 0.9 })
        .via(0.6, { min: 0.5, max: 1 })
        .via(0.8, { min: 0.15, max: 0.8 })
        .to(0),
      maxParticles: MOTES.max,
      rate: 0,
      space: "local",
      lifetime: MOTES.life,
      // скорость без направления у конуса — «от вершины»: еле-еле плывут вдоль луча
      startVelocity: { speed: { min: 0.03, max: 0.18 } },
      noise: { strength: 0.35, frequency: 0.35, speed: 0.15, ramp: 1 },
      seed: seed.value * 31 + 7,
    })
    this.p.name = "beam-motes"
    this.p.position = [LAMP.x, LAMP.y, LAMP.z]
    this.scene.add(this.p)
    // новая ночь — свой узор взвеси (детерминизм от сида)
    bus.on("night", () => {
      this.p.seed = seed.value * 31 + 7
    })
  }

  update(): void {
    const s = beamAt()
    const w = weather.value
    const dry = Math.max(0, 1 - w.rain / MOTES.rainOff)
    const fog = fogVeil(w.fog)
    const on = daylight.value ? 0 : s.power * dry
    const k = Math.round(on * (1 + MOTES.fogMore * fog) * 20) / 20
    if (k !== this.rateKey) {
      this.rateKey = k
      this.p.rate = MOTES.rate * k
    }
    if (k <= 0) return

    // яркость от завода — ступенями: цвет темнее при `add` = тусклее (у Particles нет сеттера emissive)
    const lk = Math.round(beamBright(lamp.value) * 10) / 10
    if (lk !== this.lightKey) {
      this.lightKey = lk
      const [r, g, b] = MOTES.rgb
      this.p.color = "#" + hex2(r * lk) + hex2(g * lk) + hex2(b * lk)
    }

    // ось — от фонаря к пятну (или к препятствию, #174)
    const tb = beamBlock(s.x, s.z)
    const dx = s.x - LAMP.x
    const dy = -LAMP.y
    const dz = s.z - LAMP.z
    const len = Math.hypot(dx, dy, dz) * tb
    AIM[0] = LAMP.x + dx * tb
    AIM[1] = LAMP.y + dy * tb
    AIM[2] = LAMP.z + dz * tb
    this.p.lookAt(AIM, "y")

    // конус — только при смене длины (шаг 1 м) или радиуса (шаг 0,2 м): `lamp` убывает каждый кадр
    const R = Math.round(beamRadius(lamp.value, 0) * MOTES.core * 5) / 5
    const L = Math.round(len)
    const shapeKey = L * 1000 + R
    if (shapeKey === this.shapeKey) return
    this.shapeKey = shapeKey
    const r0 = MOTES.lens * MOTES.core
    const tan = Math.max(0, R - r0) / Math.max(1, L)
    const from = Math.min(MOTES.start, L * 0.5)
    this.p.shape = {
      type: "cone",
      center: [0, from, 0],
      radius: r0 + tan * from,
      angle: Math.atan(tan),
      length: Math.max(0.5, L - from - 0.3),
    }
  }
}
