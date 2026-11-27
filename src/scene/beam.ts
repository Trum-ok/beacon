// Луч и пятно: светящийся луч от фонаря (`LAMP`) к пятну (`spot`) с затуханием по длине, прожектор
// на воде и мягкое пятно-ореол; радиус и яркость — от завода (`lamp`, `beamRadius`). Туман — плотность
// от `weather.fog`, молния (`flash`) его прореживает (`fogOptions` из `world.ts`).
// Луч — плоская трапеция вдоль оси «фонарь → пятно», повёрнутая к камере (так у неё мягкие края, а у
// цилиндра-конуса были бы жёсткий силуэт и крышка). `Material.unlit` с alpha-смешением (во встроенных
// нет «add»): тёплый цвет с малой альфой на синем читается как свет; аддитивный `.mat` — полировка.
import { BAY, BEAM, LAMP, beamRadius } from "../core/controls"
import { evt } from "../core/events"
import { flash, lamp, spot, weather } from "../core/state"
import { CAMERA, fogOptions } from "./world"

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
}

/** Тестовые точки пятна (F6 — следующая), пока ввод (`device/input.ts`) не пишет `spot` сам. */
const PROBES = [
  { x: 0, z: -40 },
  { x: BAY.left + 6, z: BAY.near - 4 },
  { x: BAY.right - 6, z: BAY.far + 8 },
  { x: 14, z: -16 },
]

/** Тестовые состояния тумана (F7), пока `core/night.ts` не пишет `weather` / `flash`. */
const FOG_PROBES = [
  { fog: 0.2, flash: 0 },
  { fog: 1, flash: 0 },
  { fog: 1, flash: 1 },
]

/** Текстура луча: u — поперёк (мягкие края), v — вдоль (0 у фонаря, 1 у пятна; тускнеет к пятну). */
const beamTexture = (): Texture => {
  const W = 32
  const H = 64
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + 0.5) / H // на desktop v = 0 — последний ряд данных
    const along = LIGHT.coneNear + (LIGHT.coneFar - LIGHT.coneNear) * Math.pow(v, 0.7)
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

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")

/** Рисует луч и пятно по `spot` и `lamp`, ведёт туман по `weather.fog` и `flash`. Подключает `src/boot.ts`. */
export class Beam extends System<"beam"> {
  private cone!: Mesh
  private disc!: Mesh
  private light!: Light
  private probe = 0
  private fogStep = 0
  private fogKey = ""
  private brightKey = -1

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

    // отладка без ввода: F6 — пятно в следующую тестовую точку (flow `beam`)
    Input.on("keydown", (e) => {
      if (e.code !== "F6" || e.repeat) return
      this.probe = (this.probe + 1) % PROBES.length
      spot.value = { ...PROBES[this.probe] }
      evt("beam probe", this.probe, "x=" + spot.value.x, "z=" + spot.value.z)
    })
    // F7 — туман: обычный → густой → густой со вспышкой молнии (пока ночь-дуга не пишет погоду сама)
    Input.on("keydown", (e) => {
      if (e.code !== "F7" || e.repeat) return
      this.fogStep = (this.fogStep + 1) % FOG_PROBES.length
      const p = FOG_PROBES[this.fogStep]
      weather.value = { ...weather.value, fog: p.fog }
      flash.value = p.flash
      evt("beam fog", this.fogStep, "fog=" + p.fog, "flash=" + p.flash)
    })
    this.place()
  }

  update(): void {
    this.place()
    // туман — только при заметной перемене (setFog каждый кадр не нужен)
    const fog = Math.round(weather.value.fog * 100)
    const fl = Math.round(flash.value * 20)
    const key = fog + ":" + fl
    if (key !== this.fogKey) {
      this.fogKey = key
      this.scene.setFog(fogOptions(fog / 100, fl / 20))
    }
  }

  /** Конус, прожектор и пятно — к текущему `spot`, радиус и яркость — от `lamp`. */
  private place(): void {
    const s = spot.value
    const R = beamRadius(lamp.value)
    const from = [LAMP.x, LAMP.y, LAMP.z]
    const dx = s.x - from[0]
    const dy = 0 - from[1]
    const dz = s.z - from[2]
    const len = Math.hypot(dx, dy, dz)

    // трапеция лежит вдоль луча и повёрнута плоскостью к камере (up-hint — направление на камеру)
    this.cone.position = [from[0], from[1], from[2]]
    this.cone.scale = [R, 1, len]
    this.cone.lookAt([s.x, 0, s.z], "-z", [
      CAMERA.at[0] - (from[0] + dx / 2),
      CAMERA.at[1] - (from[1] + dy / 2),
      CAMERA.at[2] - (from[2] + dz / 2),
    ])

    this.disc.position = [s.x, 0.06, s.z]
    this.disc.scale = [R * 2 * LIGHT.halo, 1, R * 2 * LIGHT.halo]

    this.light.lookAt([s.x, 0, s.z])
    this.light.angle = Math.min(120, (2 * Math.atan((R * 1.25) / len) * 180) / Math.PI)

    // яркость от завода: тусклый, но не гаснет
    const k = R / BEAM.radius // dimFloor…1
    const bright = Math.round(k * 50)
    if (bright !== this.brightKey) {
      this.brightKey = bright
      const kk = bright / 50
      this.light.intensity = LIGHT.lumens * kk
      this.cone.material.color = "#ffffff" + hex2(255 * kk)
      this.disc.material.color = "#ffffff" + hex2(255 * (0.4 + 0.6 * kk))
    }
  }
}
