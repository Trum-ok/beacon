// Погода по `stage`, `weather` и `flash`: атмосфера этапа (небо, вода, туман, свет, цветокоррекция —
// плавно к `ATMOS[этап]`), волна (вода — сетка, которую двигает `waveAt`), дождь (частицы: плотные у
// камеры и в луче, редкие над заливом) и вспышка молнии на весь залив (лунный свет и окружение вверх,
// засветка неба и кадра, зигзаг молнии у горизонта, туман редеет и светлеет — `fogOptions`).
import { BAY, LAMP, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { clock } from "../core/clock"
import { flash, glass, lamp, nightTime, phase, spot, stage, weather } from "../core/state"
import { waveAt } from "../core/wave"
import { ATMOS, type Atmos, CAMERA, WATER_COLOR, fogOptions, grade, hex, paintMoon, paintSky } from "./world"

/** Атмосфера: с — за сколько она проходит ~63 % пути к палитре нового этапа; раз в сколько кадров
 *  перекрашивать небо, воду, туман и свет; ступени цветокоррекции (каждая — перепечка LUT). */
const ATMOS_EASE = 4
const ATMOS_EVERY = 4
const GRADE_STEP = 0.05

/** Вода: сетка-трапеция под кадр (ряды гуще у берега), волна гаснет к горизонту. */
const WATER = {
  /** Ряды и столбцы сетки. */
  rows: 44,
  cols: 40,
  /** z ближнего и дальнего ряда, м. */
  near: -2,
  far: -950,
  /** Полуширина ряда, м: `side + spread × |z|` — шире кадра (горизонтальный fov ~105°). */
  side: 30,
  spread: 1.5,
  /** Волна в полную силу до `fullTo` м от фонаря, к `zeroAt` гаснет в ноль (горизонт ровный). */
  fullTo: 140,
  zeroAt: 420,
  /** Во сколько раз круче нормали, чем настоящий склон: серые формы читают волну только светом. */
  normalGain: 3,
}

/** Дождь: три системы частиц — у камеры, в луче, над заливом. Частота — частиц/с при `rain` = 1. */
const RAIN = {
  /** м/с — падение; ветер (`wind` = 1) сносит на `windX` м/с вбок. */
  fall: 15,
  windX: -7,
  near: { rate: 260, max: 420, size: 0.025, stretch: 0.05, color: "#cfe0ff", opacity: 0.4 },
  beam: { rate: 420, max: 520, size: 0.07, stretch: 0.05, color: "#fff0c8", opacity: 0.9 },
  bay: { rate: 700, max: 700, size: 0.09, stretch: 0.04, color: "#b8ccf0", opacity: 0.32 },
}

/** Вспышка: во сколько раз растут лунный свет и окружение при `flash` = 1, засветка неба и кадра. */
const FLASH = {
  moon: 9,
  env: 3,
  sky: 0.55,
  veil: 0.22,
  /** Зигзаг виден, пока `flash` выше этой доли силы удара (первые доли секунды). */
  bolt: 0.45,
  /** Удар: первые `peakFrames` кадров засветка сильнее (небо и кадр почти белые, свет ×2) — на видео
   *  и на телефоне вспышку видно, а не только догадываешься по зигзагу. */
  peakFrames: 3,
  peakSky: 0.4,
  peakVeil: 0.38,
}

/** Время волны, с: ночью — `nightTime` (корабли качаются в такт, `ships.ts` берёт то же), вне ночи
 *  вода идёт дальше от него же. Пишет только `Weather`. */
let idle = 0
/** Шаг обновления сетки воды, игровые с; накопитель — `waterAcc`. */
const WATER_STEP = 1 / 30
let waterAcc = 0
export const waveTime = (): number => nightTime.value + idle

const copyAtmos = (a: Atmos): Atmos => ({
  ...a,
  zenith: [...a.zenith],
  horizon: [...a.horizon],
  water: [...a.water],
  fog: [...a.fog],
  moon: [...a.moon],
})

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")

/** Детерминированный ГПСЧ для формы молнии (тот же сид ночи → та же молния). */
const rng = (s: number): (() => number) => {
  let a = s >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Рисует волну, дождь и молнии по `weather` и `flash` — только читает их (пишет `core/night.ts`).
 *  Подключает `src/boot.ts` после `Beam`. */
export class Weather extends System<"weather"> {
  private water!: Mesh
  private pos!: Float32Array
  private nrm!: Float32Array
  private uv!: Float32Array
  private idx!: Uint16Array
  private base!: Float32Array // x, z, вес волны на вершину
  private near!: Particles
  private beamRain!: Particles
  private bayRain!: Particles
  private sky!: Mesh
  private veil!: Mesh
  private bolt!: Mesh
  private moon: Light | null = null
  private rainKey = -1
  private windKey = -1
  private flashKey = -1
  private strikes = 0
  private boltOn = false
  private strikePower = 0
  /** Кадров удара осталось (`FLASH.peakFrames` с события `lightning`). */
  private peak = 0
  private peakKey = 0
  private unsubs: (() => void)[] = []
  /** Текущая атмосфера — идёт к `ATMOS[этап]`; ключи — чтобы не перекрашивать без перемены. */
  private atm: Atmos = copyAtmos(ATMOS.calm)
  private skyKey = ""
  private waterKey = ""
  private fogKey = ""
  private gradeKey = ""
  private moonKey = ""
  private moonShowKey = -1

  protected onAttach(): void {
    const scene = this.scene
    this.moon = Light.lastSun
    this.buildWater()

    const rain = (o: (typeof RAIN)["near"], name: string): Particles => {
      const p = new Particles({
        render: "stretch",
        stretch: o.stretch,
        size: o.size,
        color: o.color,
        opacity: o.opacity,
        blend: name === "rain-beam" ? "add" : "alpha",
        emissive: name === "rain-beam" ? 1.5 : 0,
        maxParticles: o.max,
        rate: 0,
        space: "world",
        lifetime: 0.9,
        startVelocity: [0, -RAIN.fall, 0],
        seed: name.length,
      })
      p.name = name
      return p
    }
    // у камеры: короткий ящик перед стеклом фонарной комнаты
    this.near = rain(RAIN.near, "rain-near")
    this.near.position = [CAMERA.at[0], CAMERA.at[1], CAMERA.at[2]]
    this.near.shape = { type: "box", min: [-9, -2, -16], max: [9, 6, -3] }
    this.near.lifetime = 0.8
    // в луче: столб над пятном, тёплые и яркие
    this.beamRain = rain(RAIN.beam, "rain-beam")
    this.beamRain.lifetime = 0.65
    // над заливом: редкие и тусклые, мелкие на экране — заливка дешёвая
    this.bayRain = rain(RAIN.bay, "rain-bay")
    this.bayRain.shape = { type: "box", min: [BAY.left - 12, 1, BAY.far - 10], max: [BAY.right + 12, 10, BAY.near + 2] }
    this.bayRain.lifetime = 0.7

    // вспышка: засветка неба (сфера внутри купола), лёгкая засветка всего кадра, зигзаг у горизонта
    this.sky = Mesh.sphere({
      name: "flash-sky",
      radius: 1,
      scale: 590,
      position: [CAMERA.at[0], 0, CAMERA.at[2]],
      material: Material.unlit({ color: "#dfe8ff00", transparent: true, doubleSided: true }),
      castShadows: false,
    })
    this.veil = Mesh.plane({
      name: "flash-veil",
      normal: [0, 0, 1],
      material: Material.unlit({ color: "#e8efff00", transparent: true }),
      castShadows: false,
      renderPriority: 7,
    })
    // плоскость перед объективом, во весь кадр
    const [ax, ay, az] = CAMERA.at
    const [lx, ly, lz] = CAMERA.lookAt
    const dl = Math.hypot(lx - ax, ly - ay, lz - az)
    this.veil.position = [ax + ((lx - ax) / dl) * 0.6, ay + ((ly - ay) / dl) * 0.6, az + ((lz - az) / dl) * 0.6]
    this.veil.lookAt([lx, ly, lz], "-z")
    this.veil.scale = [4, 4, 1]
    this.bolt = Mesh.from(this.boltGeometry(1), {
      name: "lightning-bolt",
      material: Material.unlit({ color: "#f4f7ff" }),
      castShadows: false,
    })
    this.bolt.visible = false
    scene.add(this.water, this.near, this.beamRain, this.bayRain, this.sky, this.bolt, this.veil)
    this.sky.visible = false
    this.veil.visible = false

    this.unsubs.push(
      bus.on("lightning", (power) => {
        this.strikes += 1
        this.strikePower = power
        this.peak = FLASH.peakFrames
        this.bolt.setGeometry(this.boltGeometry(this.strikes))
      }),
      // новая ночь — сразу вечер, без перетекания с рассвета
      bus.on("night", () => {
        this.atm = copyAtmos(ATMOS.calm)
        this.applyAtmos()
      }),
    )
    this.applyAtmos()
    this.update()
  }

  protected onDetach(): void {
    for (const u of this.unsubs) u()
  }

  update(): void {
    const ph = phase.value
    if (ph !== "night" && ph !== "paused") idle += clock.dt > 0 ? clock.dt : 1 / 60
    else idle = 0
    const w = weather.value

    // волна: 30 Гц игрового времени хватает глазу, вдвое дешевле для CPU и загрузки буфера при 60 FPS;
    // при 30 FPS — каждый кадр (по чётности кадра падала бы до 15 Гц)
    waterAcc += clock.dt > 0 ? clock.dt : 1 / 60
    if (waterAcc >= WATER_STEP - 1e-6) {
      waterAcc = Math.min(waterAcc - WATER_STEP, WATER_STEP)
      this.moveWater(waveTime(), w.wind)
    }

    this.rain(w.rain, w.wind)
    this.atmosphere()
    this.lightning(flash.value)
    if (this.peak > 0) this.peak--
    this.fog()
  }

  // ── атмосфера этапа ───────────────────────────────────────────────────────

  /** Палитра — плавно к этапу (на итоге — к рассвету); применяется раз в `ATMOS_EVERY` кадров. */
  private atmosphere(): void {
    const to = phase.value === "dawn" ? ATMOS.dawn : ATMOS[stage.value]
    const dt = clock.dt > 0 ? clock.dt : 1 / 60
    const k = 1 - Math.exp(-dt / ATMOS_EASE)
    const a = this.atm
    for (const key of ["zenith", "horizon", "water", "fog", "moon"] as const)
      for (let c = 0; c < 3; c++) a[key][c] += (to[key][c] - a[key][c]) * k
    a.moonLux += (to.moonLux - a.moonLux) * k
    a.env += (to.env - a.env) * k
    a.temperature += (to.temperature - a.temperature) * k
    a.exposure += (to.exposure - a.exposure) * k
    a.moonShow += (to.moonShow - a.moonShow) * k
    if (clock.frame % ATMOS_EVERY === 1) this.applyAtmos()
  }

  private applyAtmos(): void {
    const a = this.atm
    const sky = a.zenith.map(Math.round).join(",") + "|" + a.horizon.map(Math.round).join(",")
    if (sky !== this.skyKey) {
      this.skyKey = sky
      paintSky(a.zenith, a.horizon)
    }
    const ms = Math.round(a.moonShow * 50)
    if (ms !== this.moonShowKey) {
      this.moonShowKey = ms
      paintMoon(ms / 50, a.horizon)
    }
    const water = hex(a.water)
    if (water !== this.waterKey) {
      this.waterKey = water
      this.water.material.color = water
    }
    const g = Math.round(a.temperature / GRADE_STEP) * GRADE_STEP
    const e = Math.round(a.exposure / GRADE_STEP) * GRADE_STEP
    const gk = g.toFixed(2) + ":" + e.toFixed(2)
    if (gk !== this.gradeKey) {
      this.gradeKey = gk
      grade(this.scene, g, e)
    }
    const mk = hex(a.moon)
    if (this.moon && mk !== this.moonKey) {
      this.moonKey = mk
      this.moon.color = mk
    }
    this.lights()
  }

  /** Туман: плотность — `weather.fog`, оттенок — этап, вспышка прореживает. Только при заметной перемене. */
  private fog(): void {
    const fog = Math.round(weather.value.fog * 100)
    const fl = Math.round(flash.value * 20)
    const tint = this.atm.fog.map(Math.round)
    const key = fog + ":" + fl + ":" + tint.join(",")
    if (key === this.fogKey) return
    this.fogKey = key
    this.scene.setFog(fogOptions(fog / 100, fl / 20, tint))
  }

  /** Лунный свет и окружение: база этапа × вспышка молнии. */
  private lights(): void {
    const k = (Math.max(0, this.flashKey) / 20) * (this.peakKey > 0 ? 2 : 1)
    if (this.moon) this.moon.intensity = Math.round(this.atm.moonLux * (1 + FLASH.moon * k))
    this.scene.environmentIntensity = Math.round(this.atm.env * (1 + FLASH.env * k))
  }

  // ── вода ──────────────────────────────────────────────────────────────────

  private buildWater(): void {
    const R = WATER.rows
    const C = WATER.cols
    const n = (R + 1) * (C + 1)
    this.pos = new Float32Array(n * 3)
    this.nrm = new Float32Array(n * 3)
    this.uv = new Float32Array(n * 2)
    this.base = new Float32Array(n * 3)
    for (let r = 0; r <= R; r++) {
      // ряды гуще у берега: z по степени
      const t = Math.pow(r / R, 2.2)
      const z = WATER.near + (WATER.far - WATER.near) * t
      const half = WATER.side + WATER.spread * Math.abs(z)
      const d = Math.abs(z - LAMP.z)
      const wgt = d <= WATER.fullTo ? 1 : Math.max(0, 1 - (d - WATER.fullTo) / (WATER.zeroAt - WATER.fullTo))
      for (let c = 0; c <= C; c++) {
        const s = (c / C) * 2 - 1
        // столбцы гуще в середине кадра
        const x = half * Math.sign(s) * Math.pow(Math.abs(s), 1.6)
        const i = r * (C + 1) + c
        this.base[i * 3] = x
        this.base[i * 3 + 1] = z
        this.base[i * 3 + 2] = wgt
        this.uv[i * 2] = c / C
        this.uv[i * 2 + 1] = r / R
      }
    }
    const ix: number[] = []
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        const a = r * (C + 1) + c
        const b = a + 1
        const d = a + C + 1
        const e = d + 1
        ix.push(a, b, d, b, e, d)
      }
    this.idx = new Uint16Array(ix)
    this.fillWater(0, 0)
    this.water = Mesh.from(this.geometry(), {
      name: "water",
      material: Material.lit({ color: WATER_COLOR, roughness: 0.38 }),
      castShadows: false,
    })
    this.water.culling = false
  }

  private geometry(): Geometry {
    return new Geometry(this.pos, this.nrm, this.idx, this.uv)
  }

  /** Высоты по `waveAt`, нормали — по соседям сетки. */
  private fillWater(t: number, wind: number): void {
    const R = WATER.rows
    const C = WATER.cols
    const P = this.pos
    const B = this.base
    for (let i = 0; i < (R + 1) * (C + 1); i++) {
      const x = B[i * 3]
      const z = B[i * 3 + 1]
      const g = B[i * 3 + 2]
      P[i * 3] = x
      P[i * 3 + 1] = g > 0 ? waveAt(x, z, t, wind).y * g : 0
      P[i * 3 + 2] = z
    }
    for (let r = 0; r <= R; r++)
      for (let c = 0; c <= C; c++) {
        const i = r * (C + 1) + c
        const l = r * (C + 1) + Math.max(0, c - 1)
        const rt = r * (C + 1) + Math.min(C, c + 1)
        const u = Math.max(0, r - 1) * (C + 1) + c
        const dn = Math.min(R, r + 1) * (C + 1) + c
        // касательные по x и по z
        const ax = P[rt * 3] - P[l * 3]
        const ay = P[rt * 3 + 1] - P[l * 3 + 1]
        const bz = P[dn * 3 + 2] - P[u * 3 + 2]
        const by = P[dn * 3 + 1] - P[u * 3 + 1]
        // n = (−dy/dx, 1, −dy/dz)
        const nx = ax !== 0 ? (-ay / ax) * WATER.normalGain : 0
        const nz = bz !== 0 ? (-by / bz) * WATER.normalGain : 0
        const len = Math.hypot(nx, 1, nz)
        this.nrm[i * 3] = nx / len
        this.nrm[i * 3 + 1] = 1 / len
        this.nrm[i * 3 + 2] = nz / len
      }
  }

  private moveWater(t: number, wind: number): void {
    this.fillWater(t, wind)
    this.water.setGeometry(this.geometry())
  }

  // ── дождь ─────────────────────────────────────────────────────────────────

  private rain(rain: number, wind: number): void {
    const k = Math.round(Math.max(0, Math.min(1, rain)) * 20) / 20
    if (k !== this.rainKey) {
      const prev = this.rainKey
      this.rainKey = k
      this.near.rate = RAIN.near.rate * k
      this.beamRain.rate = RAIN.beam.rate * k
      this.bayRain.rate = RAIN.bay.rate * k
      if ((prev > 0) !== (k > 0) || (k === 1 && prev >= 0)) evt("rain", k.toFixed(2))
    }
    const wk = Math.round(Math.max(0, Math.min(1, wind)) * 10) / 10
    if (wk !== this.windKey) {
      this.windKey = wk
      const v: [number, number, number] = [RAIN.windX * wk, -RAIN.fall, 0]
      this.near.startVelocity = v
      this.beamRain.startVelocity = v
      this.bayRain.startVelocity = v
    }
    // столб в луче идёт за пятном; ящик — радиус «в луче», сверху с запасом на снос ветром
    if (k > 0) {
      const s = spot.value
      const R = beamRadius(lamp.value, glass.value)
      this.beamRain.position = [s.x - RAIN.windX * wk * 0.3, 0, s.z]
      this.beamRain.shape = { type: "box", min: [-R * 0.8, 0.5, -R * 0.8], max: [R * 0.8, 9, R * 0.8] }
    }
  }

  // ── молния ────────────────────────────────────────────────────────────────

  /** Зигзаг у горизонта: лента в плоскости, повёрнутой к камере. Форма — от номера удара. */
  private boltGeometry(n: number): Geometry {
    const rnd = rng(n * 7919 + 13)
    const z = -300
    let x = -110 + rnd() * 220
    const top = 60
    const segs = 9
    const pts: [number, number][] = []
    for (let i = 0; i <= segs; i++) {
      pts.push([x, top - (top - 4) * (i / segs)])
      x += (rnd() - 0.5) * 18
    }
    const vs: number[] = []
    const ns: number[] = []
    const uv: number[] = []
    const ix: number[] = []
    const W = 1.2
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i]
      const half = W * (1 - (i / segs) * 0.6)
      vs.push(px - half, py, z, px + half, py, z)
      ns.push(0, 0, 1, 0, 0, 1)
      uv.push(0, i / segs, 1, i / segs)
      if (i > 0) {
        const a = (i - 1) * 2
        ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    }
    return new Geometry(new Float32Array(vs), new Float32Array(ns), new Uint16Array(ix), new Float32Array(uv))
  }

  private lightning(f: number): void {
    const key = Math.round(Math.max(0, Math.min(1, f)) * 20)
    const pk = key > 0 ? this.peak : 0
    if (key === this.flashKey && pk === this.peakKey) return
    const was = this.flashKey
    this.flashKey = key
    this.peakKey = pk
    const k = key / 20
    const boost = pk > 0 ? 1 : 0
    this.lights()
    this.sky.visible = k > 0
    this.veil.visible = k > 0
    this.sky.material.color = "#dfe8ff" + hex2(255 * Math.min(1, FLASH.sky * k + FLASH.peakSky * boost))
    this.veil.material.color = "#e8efff" + hex2(255 * Math.min(1, FLASH.veil * k + FLASH.peakVeil * boost))
    const boltOn = k > 0 && k >= this.strikePower * FLASH.bolt
    if (boltOn !== this.boltOn) {
      this.boltOn = boltOn
      this.bolt.visible = boltOn
    }
    if (was <= 0 && key > 0) evt("flash", "on")
    if (was > 0 && key === 0) evt("flash", "off")
  }
}
