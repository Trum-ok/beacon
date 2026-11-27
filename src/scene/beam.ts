// Луч и пятно: светящийся луч от фонаря (`LAMP`) к пятну (`spot`) с затуханием по длине, прожектор
// на воде и мягкое пятно-ореол; радиус и яркость — от завода (`lamp`, `beamRadius`). Туман по этапу
// ведёт `weather.ts`.
// Луч — плоская трапеция вдоль оси «фонарь → пятно», повёрнутая к камере (так у неё мягкие края, а у
// цилиндра-конуса были бы жёсткий силуэт и крышка). `Material.unlit` с alpha-смешением (во встроенных
// нет «add»): тёплый цвет с малой альфой на синем читается как свет; аддитивный `.mat` — полировка.
import { clock } from "../core/clock"
import { BEAM, CRANK, LAMP, WAVE, beamBright, beamRadius } from "../core/controls"
import { bus } from "../core/events"
import { glass, lamp, phase, spot, weather } from "../core/state"
import { CAMERA, WINDOW_DEPTH } from "./world"

const LIGHT = {
  /** Тёплый свет лампы (sRGB). */
  rgb: [255, 226, 150],
  /** Альфа конуса у фонаря и у пятна при полном заводе (0…255). */
  coneNear: 110,
  coneFar: 26,
  /** Радиус конуса у фонаря, м. */
  lensRadius: 0.35,
  /** Яркость прожектора, лм, при полном заводе. */
  lumens: 6.0e7,
  /** Ореол пятна — во сколько раз шире радиуса «в луче». */
  halo: 1.5,
  /** Вспышка на оборот рукояти (`crank`): прибавка яркости и ширины пятна, с — время затухания. */
  pulseBright: 0.7,
  pulseWide: 0.18,
  pulseTime: 0.35,
  /** У ближнего края (глубина от камеры `nearDepth` м) ореол сжимается до радиуса «в луче» (×1/halo),
   *  к `fullDepth` м — во всю ширину: иначе вблизи пятно растягивается на угол кадра. */
  nearDepth: 17,
  fullDepth: 36,
  /** Предел раствора прожектора, °: вблизи он иначе заливает пол-кадра. */
  maxAngle: 44,
  /** У бокового края ореол сжимается по косинусу угла от оси кадра, но не меньше этой доли. */
  minSide: 0.55,
}

/** Текстура луча: u — поперёк (мягкие края), v — вдоль (0 у фонаря, 1 у пятна; тускнеет к пятну). */
const beamTexture = (): Texture => {
  const W = 32
  const H = 64
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + 0.5) / H // на desktop v = 0 — последний ряд данных
    // у стекла окна луч проявляется плавно, а не обрезанной кромкой
    const fadeIn = Math.min(1, v / 0.1)
    const along = (LIGHT.coneNear + (LIGHT.coneFar - LIGHT.coneNear) * Math.pow(v, 0.7)) * fadeIn * fadeIn * (3 - 2 * fadeIn)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W
      const across = Math.pow(Math.max(0, 1 - Math.abs(2 * u - 1)), 1.3)
      const k = (j * W + i) * 4
      px[k] = LIGHT.rgb[0]
      px[k + 1] = LIGHT.rgb[1]
      px[k + 2] = LIGHT.rgb[2]
      px[k + 3] = Math.round(along * across)
    }
  }
  return Texture.fromPixels(W, H, px)
}

/** Трапеция луча в локальных осях: от фонаря (z = 0, полуширина `r0`) к пятну (z = −1, полуширина 1),
 *  плоскость XZ, нормаль +Y. Сетка 4×8, чтобы текстура не ломалась по диагонали трапеции. */
const beamGeometry = (r0: number): Geometry => {
  const C = 4
  const L = 8
  const vs: number[] = []
  const ns: number[] = []
  const uv: number[] = []
  const ix: number[] = []
  for (let l = 0; l <= L; l++) {
    const t = l / L
    const half = r0 + (1 - r0) * t
    for (let c = 0; c <= C; c++) {
      const s = c / C
      vs.push((2 * s - 1) * half, 0, -t)
      ns.push(0, 1, 0)
      uv.push(s, t)
    }
  }
  for (let l = 0; l < L; l++)
    for (let c = 0; c < C; c++) {
      const a = l * (C + 1) + c
      const b = a + 1
      const d = a + C + 1
      const e = d + 1
      ix.push(a, b, d, b, e, d)
    }
  return new Geometry(new Float32Array(vs), new Float32Array(ns), new Uint16Array(ix), new Float32Array(uv))
}

/** Радиальный градиент пятна: яркое ядро, мягкий край. */
const spotTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const dx = (i + 0.5) / N - 0.5
      const dy = (j + 0.5) / N - 0.5
      const r = Math.min(1, Math.hypot(dx, dy) * 2)
      const core = r < 0.62 ? 1 : Math.max(0, 1 - (r - 0.62) / 0.38)
      const a = 255 * Math.pow(core, 1.6) * (0.75 + 0.25 * (1 - r))
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 236
      px[k + 2] = 180
      px[k + 3] = Math.round(a)
    }
  return Texture.fromPixels(N, N, px)
}

/** с — за сколько фонарь гаснет на рассвете. */
const DAWN_OUT = 2.5

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")

/** Рисует луч и пятно по `spot` и `lamp` — только читает их
 *  (пишут `device/input.ts` и `core/night.ts`). Подключает `src/boot.ts`. */
export class Beam extends System<"beam"> {
  private cone!: Mesh
  private disc!: Mesh
  private light!: Light
  private brightKey = -1
  /** Вспышка луча на оборот рукояти, 1 → 0 за `LIGHT.pulseTime` — даже при полном заводе. */
  private pulse = 0
  /** Рассвет: фонарь гаснет, 1 → 0 за `DAWN_OUT` с (снаружи на пролёте `finale.ts` луча уже нет). */
  private lit = 1

  protected onAttach(): void {
    const scene = this.scene
    this.cone = Mesh.from(beamGeometry(LIGHT.lensRadius / BEAM.radius), {
      name: "beam-cone",
      material: Material.unlit({ color: "#ffffff", map: beamTexture(), transparent: true, doubleSided: true }),
      castShadows: false,
    })
    this.disc = Mesh.plane({
      name: "beam-spot",
      normal: [0, 1, 0],
      material: Material.unlit({ color: "#ffffff", map: spotTexture(), transparent: true }),
      castShadows: false,
    })
    this.light = Light.spot({ color: "#ffe2a0", intensity: LIGHT.lumens, range: 140, angle: 20 })
    this.light.position = [LAMP.x, LAMP.y, LAMP.z]
    scene.add(this.cone, this.disc, this.light)
    bus.on("crank", () => { this.pulse = 1 })

    this.place()
  }

  update(): void {
    if (this.pulse > 0) this.pulse = Math.max(0, this.pulse - clock.dt / LIGHT.pulseTime)
    // часы ночи на рассвете могут идти ×30 (F) — гасим по времени кадра SDK
    const on = phase.value === "dawn" ? Math.max(0, this.lit - Time.dt / DAWN_OUT) : 1
    if (on !== this.lit) {
      this.lit = on
      this.brightKey = -1
      for (const m of [this.cone, this.disc, this.light]) m.visible = on > 0
    }
    if (on <= 0) return
    this.place()
  }

  /** Множитель яркости севшей лампы: 1 при заводе ≥ `CRANK.low`, ниже — провалы до `BEAM.sputter`
   *  тем глубже, чем меньше завод. От игрового времени — та же ночь кадр в кадр. */
  private sputter(): number {
    const depth = Math.max(0, (CRANK.low - lamp.value) / CRANK.low)
    if (depth === 0) return 1
    const t = clock.now
    const w = 0.5 + 0.5 * Math.sin(t * 9.1) * Math.sin(t * 3.7 + 1.3)
    const dip = Math.max(0, w - 0.35) / 0.65
    return 1 - (1 - BEAM.sputter) * Math.min(1, 0.4 + depth) * dip
  }

  /** Конус, прожектор и пятно — к текущему `spot`, радиус и яркость — от `lamp`. */
  private place(): void {
    const s = spot.value
    const p = this.pulse
    const R = beamRadius(lamp.value, glass.value) * (1 + LIGHT.pulseWide * p)
    const from = [LAMP.x, LAMP.y, LAMP.z]
    const dx = s.x - from[0]
    const dy = 0 - from[1]
    const dz = s.z - from[2]
    const len = Math.hypot(dx, dy, dz)

    // трапеция начинается у стекла окна (`WINDOW_DEPTH` от фонаря по горизонтали), а не в фонаре:
    // внутри фонарной комнаты, у самой камеры, её яркий конец резала бы стена под окном;
    // лежит вдоль луча и повёрнута плоскостью к камере (up-hint — направление на камеру)
    const k0 = Math.min(0.5, WINDOW_DEPTH / Math.max(1, Math.hypot(dx, dz)))
    this.cone.position = [from[0] + dx * k0, from[1] + dy * k0, from[2] + dz * k0]
    this.cone.scale = [R, 1, len * (1 - k0)]
    this.cone.lookAt([s.x, 0, s.z], "-z", [
      CAMERA.at[0] - (from[0] + dx / 2),
      CAMERA.at[1] - (from[1] + dy / 2),
      CAMERA.at[2] - (from[2] + dz / 2),
    ])

    // над гребнями: волна шторма (`WAVE`) иначе перекрывает пятно
    const amp = WAVE.calmAmp + (WAVE.stormAmp - WAVE.calmAmp) * Math.max(0, Math.min(1, weather.value.wind))
    this.disc.position = [s.x, 0.06 + amp, s.z]
    const depth = CAMERA.at[2] - s.z
    const t = Math.max(0, Math.min(1, (depth - LIGHT.nearDepth) / (LIGHT.fullDepth - LIGHT.nearDepth)))
    // у боковых краёв широкий кадр растягивает пятно ~1/cos² угла от оси — сжимаем
    const side = Math.cos(Math.atan2(Math.abs(s.x - CAMERA.at[0]), Math.max(1, depth)))
    const halo = (1 + (LIGHT.halo - 1) * t) * Math.max(LIGHT.minSide, side)
    this.disc.scale = [R * 2 * halo, 1, R * 2 * halo]

    this.light.lookAt([s.x, 0, s.z])
    this.light.angle = Math.min(LIGHT.maxAngle, (2 * Math.atan((R * 1.25) / len) * 180) / Math.PI)

    // яркость от завода (садится сильнее радиуса) и стекла: тусклый, но не гаснет; ниже `CRANK.low` — «чихает»
    const k = beamBright(lamp.value) * (beamRadius(1, glass.value) / BEAM.radius) * this.sputter() // brightFloor…1
    const bright = Math.round(k * 50) * 100 + Math.round(p * 20)
    if (bright !== this.brightKey || this.lit < 1) {
      this.brightKey = bright
      const kk = (Math.round(k * 50) / 50) * this.lit
      const pp = Math.round(p * 20) / 20
      this.light.intensity = LIGHT.lumens * kk * (1 + LIGHT.pulseBright * pp)
      this.cone.material.color = "#ffffff" + hex2(255 * Math.min(1, kk + 0.4 * pp))
      this.disc.material.color = "#ffffff" + hex2(255 * Math.min(1, 0.4 + 0.6 * kk + 0.3 * pp))
    }
  }
}
