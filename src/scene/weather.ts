// Погода по `stage`, `weather` и `flash`: атмосфера этапа (небо, вода, туман, свет, цветокоррекция —
// плавно к `ATMOS[этап]`), волна (вода — сетка, которую двигает волна `core/wave.ts`), дождь (частицы: плотные у
// камеры и в луче, редкие над заливом) и вспышка молнии на весь залив (лунный свет и окружение вверх,
// засветка неба и кадра, зигзаг молнии у горизонта, туман редеет и светлеет — `fogOptions`).
import { BAY, LAMP, beamBright, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { clock } from "../core/clock"
import { daylight, flash, glass, lamp, nightTime, phase, spot, stage, weather } from "../core/state"
import { newWaveFrame, swell, SWELL, WAVE_N, WAVE_SHAPE, type WaveFrame, waveFrame } from "../core/wave"
import { beamAt } from "./beam"
import { beamBlock } from "./beam-block"
import { ATMOS, type Atmos, CAMERA, MOON_AT, WATER_COLOR, fogOptions, fogVeil, grade, hex, paintMoon, paintSky } from "./world"

/** Атмосфера: с — за сколько она проходит ~63 % пути к палитре нового этапа; раз в сколько кадров
 *  перекрашивать небо, воду, туман и свет; ступени цветокоррекции (каждая — перепечка LUT). */
const ATMOS_EASE = 4
const ATMOS_EVERY = 4
const GRADE_STEP = 0.05
/** К рассвету палитра едет далеко (тёплый свет) — ступени крупнее, перепечек LUT вдвое меньше. */
const GRADE_STEP_DAWN = 0.1

/** Цвет sRGB 0…255 → целое 0xRRGGBB (округлено): ключ «перекрасить ли» без строк. */
const rgbKey = (c: readonly number[]): number => {
  const q = (v: number): number => Math.max(0, Math.min(255, Math.round(v)))
  return q(c[0]) * 65536 + q(c[1]) * 256 + q(c[2])
}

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

/** Шейдер моря (`assets/shaders/water.mat`): во сколько раз круче настоящего склона нормаль большой волны —
 *  мягче, чем у lit (`WATER.normalGain`): там волну читает только свет, здесь ещё рябь и отражение неба. */
const SEA = {
  normalGain: 1.3,
  /** Сила света пятна луча в воде (`lampFx.y`): тёплый рассеянный слой и золотые искры на склонах ряби. */
  beamGain: 1,
  /** Шейдер не загрузился — столько попыток всего, пауза перед N-й — `retryMs × (N − 1)` мс. */
  tries: 3,
  retryMs: 1500,
  /** Запасной `Material.lit` (шейдер не загрузился): не зеркало — при 0,38 гладь отражала небо ровным листом. */
  litRoughness: 0.6,
}

/** Дождь: три системы частиц — у камеры, в луче, над заливом. Частота — частиц/с при `rain` = 1. */
const RAIN = {
  /** м/с — падение; ветер (`wind` = 1) сносит на `windX` м/с вбок. */
  fall: 15,
  windX: -7,
  /** #137: у камеры и над заливом штрихов втрое-вдвое реже и они прозрачнее — в шторм залив не тонет в
   *  серой штриховке, огни и пена кораблей читаются; дождь виден в первую очередь в луче (`beam`). */
  near: { rate: 110, max: 200, size: 0.022, stretch: 0.05, color: "#bcd4ff", opacity: 0.26 },
  beam: { rate: 420, max: 520, size: 0.07, stretch: 0.05, color: "#fff0c8", opacity: 0.9 },
  bay: { rate: 320, max: 360, size: 0.08, stretch: 0.04, color: "#9fbcf0", opacity: 0.2 },
}

/** Вспышка: во сколько раз растут лунный свет и окружение при `flash` = 1, засветка неба и кадра. */
const FLASH = {
  moon: 9,
  env: 1.2,
  /** Засветка неба — сфера ближе облаков: слабее, чтобы сквозь неё читались облака, подсвеченные
   *  изнутри (`horizon.ts`, `CLOUD_FLASH`), а не ровная серая пелена. Цвет — голубой, не белый. */
  sky: 0.3,
  skyColor: "#b8ccff",
  veil: 0.04,
  veilColor: "#c4d6ff",
  /** Зигзаг виден, пока `flash` выше этой доли силы удара (первые доли секунды). */
  bolt: 0.45,
  /** Свечение зигзага, линейное HDR: ярче 1 — bloom и `lensFlare` на миг удара дают блик. */
  /** В 300 м туман шторма съедает почти всё (`maxOpacity` 0,94): при 12 зигзаг выходил серой ниткой. */
  boltGlow: [48, 50, 56] as [number, number, number],
  /** Полуширина зигзага у верха, м (в 300 м от камеры). */
  boltHalf: 3.2,
  /** Удар (#137): первые `peakFrames` кадров вспышка держится на полную силу удара (`flash` в ядре
   *  сразу начинает гаснуть), засветка сильнее и свет ×2 — на видео и на телефоне вспышку видно
   *  3–4 кадра, а не только догадываешься по зигзагу. */
  peakFrames: 4,
  peakSky: 0.2,
  peakVeil: 0.08,
  /** Контровой свет вспышки: бьёт от горизонта к камере, холодный — вода вспыхивает бликом, скалы и
   *  корабли на ней читаются чёткими силуэтами («на миг виден весь залив»), а не тонут в серой засветке. */
  backDir: [-0.15, -0.32, 0.94] as [number, number, number],
  backColor: "#d4e2ff",
}

/** Видимый туман (#107): две низкие пелены над водой (лежат плоско, клочьями, дрейфуют) и три полосы-гряды
 *  поперёк залива (стоят к камере, дальняя закрывает горизонт). Все — unlit transparent, без света и
 *  теней, `renderPriority` 3: пятно, луч и огни рисуются поверх. Сила — `fogVeil(weather.fog)`; при 0
 *  узлы скрыты (в тихо заливки нет). Цвет и множитель альфы — `ATMOS[этап].mist` / `.veil` (`world.ts`):
 *  в тумане голубой во всю силу, в дождь (×0,4) и шторм (×0,25) тоньше и синее — ночь не молочно-серая.
 *  Дрейф — синус по x (и чуть по z) от `waveTime`: та же ночь кадр в кадр. */
const MIST = {
  /** Низкие пелены: центр по z, размер (x, z), высота над водой, альфа при силе 1, дрейф ±м и период, с. */
  lowZ: -62,
  lowSize: [190, 96] as [number, number],
  low: [
    { y: 1.3, alpha: 0.78, sway: 11, drift: 2.5, period: 64, phase: 0, seed: 11 },
    { y: 3.0, alpha: 0.55, sway: 15, drift: 3.5, period: 91, phase: 2.1, seed: 29 },
  ],
  /** Доля ровной дымки под клочьями (0 — одни клочья): пелена читается сплошной, а не пятнами. */
  floor: 0.22,
  /** Дыра под лучом (#138): пятно прорезает пелену — внутри `hole` × радиус луча чисто, к `holeSoft` ×
   *  радиус пелена снова во всю силу; «скалы видны, только пока на них светишь». */
  hole: 0.7,
  holeSoft: 1.5,
  /** Гряды: z, ширина и высота, м, низ чуть под водой; ближняя — за полосой кораблей у горизонта
   *  (`BAY.far` = −80, появляются у −79) — их огни тонут в ней наполовину. */
  banks: [
    { z: -76, w: 240, h: 8, alpha: 0.55, sway: 16, period: 77, phase: 1, seed: 5 },
    { z: -150, w: 480, h: 26, alpha: 0.75, sway: 26, period: 103, phase: 3.3, seed: 17 },
    { z: -330, w: 1000, h: 90, alpha: 1, sway: 40, period: 131, phase: 4.6, seed: 23 },
  ],
}

/** Гладкий шум по решётке (value noise): тот же сид — та же картинка. */
const noise2 = (seed: number): ((x: number, y: number) => number) => {
  const h = (i: number, j: number): number => {
    let t = Math.imul(i * 374761393 + j * 668265263 + seed * 1442695041, 1274126177) >>> 0
    t = Math.imul(t ^ (t >>> 13), 1103515245) >>> 0
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296
  }
  return (x, y) => {
    const i = Math.floor(x)
    const j = Math.floor(y)
    const fx = x - i
    const fy = y - j
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const a = h(i, j) + (h(i + 1, j) - h(i, j)) * sx
    const b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * sx
    return a + (b - a) * sy
  }
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Размер текстуры низкой пелены, px. */
const MIST_TEX = 128

/** Пелена над водой (#138): ровная дымка с клочьями, вытянутыми поперёк кадра (по x), к дальнему краю
 *  залива гуще (`far`), края мягкие. Возвращает альфу по рядам данных (row-major, `MIST_TEX`²): из неё
 *  каждый кадр вырезается дыра под лучом (`Weather.carve`). Ряд данных j ↔ v = 1 − (j + 0,5)/H (desktop),
 *  v = 1 — дальний край (−z). */
const mistAlpha = (seed: number): Uint8Array => {
  const W = MIST_TEX
  const H = MIST_TEX
  const n = noise2(seed)
  const a = new Uint8Array(W * H)
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + 0.5) / H
    // #156: у ближнего края (берег и гавань, z > ~−34) пелены нет — она начинается за гаванью
    const far = smooth(0.2, 0.62, v)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W
      const f = 0.65 * n(u * 3, v * 9) + 0.35 * n(u * 8 + 7, v * 21 + 3)
      const edge = smooth(0, 0.16, Math.min(u, 1 - u)) * smooth(0, 0.14, Math.min(v, 1 - v))
      a[j * W + i] = Math.round(255 * (MIST.floor + (1 - MIST.floor) * smooth(0.3, 0.78, f)) * far * edge)
    }
  }
  return a
}

/** Белая RGBA-текстура с альфой `a` (`MIST_TEX`²). */
const alphaTexture = (a: Uint8Array): Texture => {
  const px = new Uint8Array(a.length * 4)
  for (let p = 0; p < a.length; p++) {
    px[p * 4] = 255
    px[p * 4 + 1] = 255
    px[p * 4 + 2] = 255
    px[p * 4 + 3] = a[p]
  }
  return Texture.fromPixels(MIST_TEX, MIST_TEX, px)
}

/** Гряда: плотная у воды, к верху тает клубами (верх по x гуляет), края по x мягкие. */
const bankTexture = (seed: number): Texture => {
  const W = 128
  const H = 32
  const n = noise2(seed)
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + 0.5) / H // на desktop v = 0 — последний ряд данных; 1 — верх
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W
      const top = 0.45 + 0.55 * (0.7 * n(u * 6, 0.5) + 0.3 * n(u * 15 + 4, 1.5))
      const body = Math.pow(Math.max(0, 1 - v / top), 1.3) * (0.75 + 0.25 * n(u * 10 + 9, v * 3))
      const edge = smooth(0, 0.18, Math.min(u, 1 - u))
      const k = (j * W + i) * 4
      px[k] = 255
      px[k + 1] = 255
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * body * edge)
    }
  }
  return Texture.fromPixels(W, H, px)
}

/** Квад 1×1 с центром в нуле и известными UV (u → +x, v → +y или −z): `up` — стоит к камере (XY),
 *  иначе лежит на воде (XZ, лицом вверх). */
const quad = (up: boolean): Geometry =>
  new Geometry(
    new Float32Array(up ? [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0] : [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5]),
    new Float32Array(up ? [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1] : [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    new Uint16Array([0, 1, 2, 0, 2, 3]),
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  )

/** Лунный свет вне вспышки — сзади-сбоку, как его ставит `world.ts`. */
const MOON_DIR: [number, number, number] = [0.35, -0.45, -0.8]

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
  mist: [...a.mist],
})

/** Цветовые поля палитры этапа — один массив на модуль, а не литерал на кадр. */
const ATMOS_KEYS = ["zenith", "horizon", "water", "fog", "moon", "mist"] as const

/** Ступень палитры: у самой цели — ровно цель, иначе — кратное `step`. */
const snap = (v: number, t: number, step: number): number => (Math.abs(v - t) < step / 2 ? t : Math.round(v / step) * step)

/** Скретч для сеттеров узлов: SDK копирует компоненты сразу (`cx/cy/cz`), массив не хранит. */
const V3: [number, number, number] = [0, 0, 0]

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
  /** Сетка воды — одна на всю жизнь: буферы правим на месте и отдаём `setGeometry`. */
  private geo!: Geometry
  /** На вершину × волну (`WAVE_N` подряд): sin и cos(k·p) и вес волны A·фильтр шага сетки. */
  private ws!: Float32Array
  private wc!: Float32Array
  private wa!: Float32Array
  /** На ряд: вес волны (гаснет к горизонту); `waveRows` — сколько ближних рядов вообще качается. */
  private rg!: Float32Array
  private waveRows = 0
  private wf: WaveFrame = newWaveFrame()
  /** sin и cos фаз волн текущего кадра. */
  private frS = [0, 0, 0, 0]
  private frC = [0, 0, 0, 0]
  /** Шейдер моря (`assets/shaders/water.mat`), пока не загрузился или не собрался — null (вода на `Material.lit`). */
  private sea: Material | null = null
  private seaLit = 1
  /** Фазы волн для шейдера, свёрнутые в 0…2π (без аллокаций в кадре). */
  private seaPh = [0, 0, 0, 0]
  /** Рассвет моря 0…1: рябь мельче, отражение ровнее (`dawn` в water.mat). */
  private seaDawn = 0
  private near!: Particles
  private beamRain!: Particles
  private bayRain!: Particles
  private sky!: Mesh
  private veil!: Mesh
  private bolt!: Mesh
  /** Солнце сцены (ночью — луна). Читается живым: на рассвете `finale.ts` пересоздаёт его с тенями. */
  private get moon(): Light | null {
    return Light.lastSun
  }
  private rainKey = -1
  private windKey = -1
  private flashKey = -1
  private strikes = 0
  private boltOn = false
  private strikePower = 0
  /** Кадров удара осталось (`FLASH.peakFrames` с события `lightning`). */
  private peak = 0
  private peakKey = 0
  /** Вспышка этого кадра: `flash`, на ударе — не ниже силы удара. */
  private flashNow = 0
  private unsubs: (() => void)[] = []
  /** Текущая атмосфера — идёт к `ATMOS[этап]`; ключи — чтобы не перекрашивать без перемены. */
  private atm: Atmos = copyAtmos(ATMOS.calm)
  private skyKey = -1
  private waterKey = -1
  private fogKey = -1
  private gradeT = NaN
  private gradeE = NaN
  private moonKey = -1
  private moonShowKey = -1
  /** Луна сейчас светит контровым светом вспышки. */
  private backlit = false
  /** Радиус, под который сейчас ящик дождя в луче. */
  private beamRainR = -1
  /** Видимый туман: низкие пелены, потом гряды (порядок `MIST.low`, `MIST.banks`); ключ цвета и альфы. */
  private mist: Mesh[] = []
  private mistKey = -1
  /** Низкие пелены: исходная альфа, текстура и прямоугольник дыры под лучом в px [x0, y0, x1, y1). */
  private lowAlpha: Uint8Array[] = []
  private lowTex: Texture[] = []
  private holes: number[][] = []
  private holeBuf = new Uint8Array(MIST_TEX * MIST_TEX * 4)

  protected onAttach(): void {
    const scene = this.scene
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
      material: Material.unlit({ color: FLASH.skyColor + "00", transparent: true, doubleSided: true }),
      castShadows: false,
    })
    this.veil = Mesh.plane({
      name: "flash-veil",
      normal: [0, 0, 1],
      material: Material.unlit({ color: FLASH.veilColor + "00", transparent: true }),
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
      // HDR (свечение ≫ 1): сквозь туман вспышки берёт bloom и `lensFlare`; видимость — только `visible`
      // (`lightning`), материал не меняется
      material: Material.lit({ color: "#000000", roughness: 1, emissive: FLASH.boltGlow }),
      castShadows: false,
      // поверх гряд тумана (`renderPriority` 3): зигзаг не тонет в дальней гряде
      renderPriority: 4,
    })
    this.bolt.visible = false
    this.buildMist()
    scene.add(this.water, ...this.mist, this.near, this.beamRain, this.bayRain, this.sky, this.bolt, this.veil)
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
      this.moveMist(waveTime())
    }

    // удар: `peakFrames` кадров вспышка держится на силе удара (в ядре `flash` гаснет с первого кадра)
    this.flashNow = this.peak > 0 ? Math.max(flash.value, this.strikePower) : flash.value
    this.seaFrame()
    // рассвет (`phase` = `dawn`) — ясно: ядро замирает с погодой последнего кадра ночи, и если ночь кончилась
    // раньше таймера (все в гавани), в `weather.rain` остаётся хвост дождя — над пейзажем итога шёл дождь (#170)
    this.rain(ph === "dawn" ? 0 : w.rain, w.wind)
    this.atmosphere()
    this.lightning(this.flashNow)
    if (this.peak > 0) this.peak--
    this.fog()
    this.paintMist(w.fog)
  }

  // ── видимый туман ─────────────────────────────────────────────────────────

  private buildMist(): void {
    const flat = quad(false)
    const up = quad(true)
    const make = (name: string, geo: Geometry, tex: Texture): Mesh => {
      const m = Mesh.from(geo, {
        name,
        material: Material.unlit({ color: "#ffffff00", map: tex, transparent: true, doubleSided: true }),
        castShadows: false,
        renderPriority: 3,
      })
      m.culling = false
      m.visible = false
      return m
    }
    for (const l of MIST.low) {
      const a = mistAlpha(l.seed)
      const tex = alphaTexture(a)
      const m = make("fog-low", flat, tex)
      m.scale = [MIST.lowSize[0], 1, MIST.lowSize[1]]
      this.mist.push(m)
      this.lowAlpha.push(a)
      this.lowTex.push(tex)
      this.holes.push([0, 0, 0, 0])
    }
    for (const b of MIST.banks) {
      const m = make("fog-bank", up, bankTexture(b.seed))
      m.scale = [b.w, b.h, 1]
      this.mist.push(m)
    }
    this.moveMist(waveTime())
  }

  /** Дрейф: пелены и гряды медленно ходят по x (пелены — чуть и по z), каждая со своим периодом. */
  private moveMist(t: number): void {
    if (!this.mist[0]?.visible) return
    const nl = MIST.low.length
    for (let i = 0; i < nl; i++) {
      const l = MIST.low[i]
      const a = (t / l.period) * Math.PI * 2 + l.phase
      V3[0] = Math.sin(a) * l.sway
      V3[1] = l.y
      V3[2] = MIST.lowZ + Math.cos(a * 0.7) * l.drift
      this.mist[i].position = V3
      this.carve(i, V3[0], V3[2])
    }
    for (let i = 0; i < MIST.banks.length; i++) {
      const b = MIST.banks[i]
      const a = (t / b.period) * Math.PI * 2 + b.phase
      V3[0] = Math.sin(a) * b.sway
      V3[1] = b.h / 2 - 1
      V3[2] = b.z
      this.mist[nl + i].position = V3
    }
  }

  /** Дыра под пятном луча в низкой пелене `i` с центром (cx, cz): переписывается только прямоугольник
   *  старой и новой дыры (~1–2 тыс. px, `Texture.update`), раз в шаг воды (30 Гц). Вне ночи луча нет — дыры нет. */
  private carve(i: number, cx: number, cz: number): void {
    const W = MIST_TEX
    const H = MIST_TEX
    const [sx, sz] = MIST.lowSize
    const ph = phase.value
    const R = (ph === "night" || ph === "paused") && !daylight.value ? beamRadius(lamp.value, glass.value) : 0
    const s = spot.value
    // пятно в px текстуры: u = x/sx + 0,5 → столбец; v = 0,5 − z/sz, ряд данных j = (1 − v)·H − 0,5
    const ci = ((s.x - cx) / sx + 0.5) * W - 0.5
    const cj = (0.5 + (s.z - cz) / sz) * H - 0.5
    const ri = ((R * MIST.holeSoft) / sx) * W
    const rj = ((R * MIST.holeSoft) / sz) * H
    const nx0 = R > 0 ? Math.max(0, Math.floor(ci - ri)) : 0
    const ny0 = R > 0 ? Math.max(0, Math.floor(cj - rj)) : 0
    const nx1 = R > 0 ? Math.min(W, Math.ceil(ci + ri) + 1) : 0
    const ny1 = R > 0 ? Math.min(H, Math.ceil(cj + rj) + 1) : 0
    const old = this.holes[i]
    const hasNew = nx1 > nx0 && ny1 > ny0
    const hasOld = old[2] > old[0] && old[3] > old[1]
    if (!hasNew && !hasOld) return
    const x0 = hasOld ? (hasNew ? Math.min(old[0], nx0) : old[0]) : nx0
    const y0 = hasOld ? (hasNew ? Math.min(old[1], ny0) : old[1]) : ny0
    const x1 = hasOld ? (hasNew ? Math.max(old[2], nx1) : old[2]) : nx1
    const y1 = hasOld ? (hasNew ? Math.max(old[3], ny1) : old[3]) : ny1
    const w = x1 - x0
    const h = y1 - y0
    const a = this.lowAlpha[i]
    const buf = this.holeBuf
    const inner = MIST.hole / MIST.holeSoft
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const gi = x0 + x
        const gj = y0 + y
        let k = 1
        if (hasNew) {
          const dx = (gi - ci) / ri
          const dy = (gj - cj) / rj
          k = smooth(inner, 1, Math.sqrt(dx * dx + dy * dy))
        }
        const o = (y * w + x) * 4
        buf[o] = 255
        buf[o + 1] = 255
        buf[o + 2] = 255
        buf[o + 3] = Math.round(a[gj * W + gi] * k)
      }
    this.lowTex[i].update(x0, y0, w, h, buf.subarray(0, w * h * 4))
    old[0] = nx0
    old[1] = ny0
    old[2] = nx1
    old[3] = ny1
  }

  /** Альфа — `fogVeil(fog)` × `ATMOS[].veil` (ступенями 1/40), цвет — `ATMOS[].mist` этапа. */
  private paintMist(fog: number): void {
    const v = Math.round(fogVeil(fog) * this.atm.veil * 40)
    const c = this.atm.mist
    const key = v * 0x1000000 + rgbKey(c)
    if (key === this.mistKey) return
    const was = this.mistKey >= 0x1000000
    this.mistKey = key
    const k = v / 40
    const col = hex(c)
    const alphas = [...MIST.low.map((l) => l.alpha), ...MIST.banks.map((b) => b.alpha)]
    this.mist.forEach((m, i) => {
      m.visible = k > 0
      if (k > 0) m.material.color = col + hex2(255 * alphas[i] * k)
    })
    if (k > 0 && !was) this.moveMist(waveTime())
    if ((k > 0) !== was) evt("mist", k > 0 ? "on" : "off")
  }

  // ── атмосфера этапа ───────────────────────────────────────────────────────

  /** Палитра — плавно к этапу (на итоге — к рассвету); применяется раз в `ATMOS_EVERY` кадров. */
  private atmosphere(): void {
    const to = phase.value === "dawn" ? ATMOS.dawn : ATMOS[stage.value]
    const dt = clock.dt > 0 ? clock.dt : 1 / 60
    const k = 1 - Math.exp(-dt / ATMOS_EASE)
    const a = this.atm
    for (const key of ATMOS_KEYS)
      for (let c = 0; c < 3; c++) a[key][c] += (to[key][c] - a[key][c]) * k
    a.veil += (to.veil - a.veil) * k
    a.moonLux += (to.moonLux - a.moonLux) * k
    a.env += (to.env - a.env) * k
    a.temperature += (to.temperature - a.temperature) * k
    a.exposure += (to.exposure - a.exposure) * k
    a.moonShow += (to.moonShow - a.moonShow) * k
    if (clock.frame % ATMOS_EVERY === 1) this.applyAtmos()
  }

  private applyAtmos(): void {
    const a = this.atm
    const sky = rgbKey(a.zenith) * 0x1000000 + rgbKey(a.horizon)
    if (sky !== this.skyKey) {
      this.skyKey = sky
      paintSky(a.zenith, a.horizon)
    }
    const ms = Math.round(a.moonShow * 50)
    if (ms !== this.moonShowKey) {
      this.moonShowKey = ms
      paintMoon(ms / 50, a.horizon)
    }
    const water = rgbKey(a.water)
    if (water !== this.waterKey) {
      this.waterKey = water
      this.water.material.color = hex(a.water)
    }
    this.seaColors()
    // ступенями; у самой цели — ровно цель (палитра этапа та же, что без ступеней)
    const to = phase.value === "dawn" ? ATMOS.dawn : ATMOS[stage.value]
    const step = phase.value === "dawn" ? GRADE_STEP_DAWN : GRADE_STEP
    const g = snap(a.temperature, to.temperature, step)
    const e = snap(a.exposure, to.exposure, step)
    if (g !== this.gradeT || e !== this.gradeE) {
      this.gradeT = g
      this.gradeE = e
      grade(this.scene, g, e)
    }
    const mk = rgbKey(a.moon)
    if (this.moon && !this.backlit && mk !== this.moonKey) {
      this.moonKey = mk
      this.moon.color = hex(a.moon)
    }
    this.lights()
  }

  /** Туман: плотность — `weather.fog`, оттенок — этап, вспышка прореживает. Только при заметной перемене. */
  private fog(): void {
    const fog = Math.round(weather.value.fog * 100)
    const fl = Math.round(this.flashNow * 20)
    const key = (fog * 21 + fl) * 0x1000000 + rgbKey(this.atm.fog)
    if (key === this.fogKey) return
    this.fogKey = key
    this.scene.setFog(fogOptions(fog / 100, fl / 20, this.atm.fog.map(Math.round)))
  }

  /** Лунный свет и окружение: база этапа × вспышка молнии. */
  private lights(): void {
    const k = (Math.max(0, this.flashKey) / 20) * (this.peakKey > 0 ? 2 : 1)
    if (this.moon) {
      this.moon.intensity = Math.round(this.atm.moonLux * (1 + FLASH.moon * k))
      const back = k > 0
      if (back !== this.backlit) {
        this.backlit = back
        this.moon.direction = back ? FLASH.backDir : MOON_DIR
        if (back) this.moon.color = FLASH.backColor
        else {
          this.moonKey = rgbKey(this.atm.moon)
          this.moon.color = hex(this.atm.moon)
        }
      }
    }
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
    this.prepareWave()
    for (let i = 0; i < n; i++) {
      this.pos[i * 3] = this.base[i * 3]
      this.pos[i * 3 + 2] = this.base[i * 3 + 1]
      this.nrm[i * 3 + 1] = 1
    }
    this.geo = new Geometry(this.pos, this.nrm, this.idx, this.uv)
    // буферы — те, что держит сетка (если конструктор их скопировал, правим копию)
    this.pos = this.geo.vertices
    this.nrm = this.geo.normals
    this.fillWater(0, 0)
    this.water = Mesh.from(this.geo, {
      name: "water",
      material: this.litSea(),
      castShadows: false,
    })
    this.water.culling = false
    this.loadSea(1)
  }

  /** Запасной материал моря (шейдер не загрузился): lit по цвету этапа + рябь текстурой — светлые и тёмные
   *  штрихи поперёк взгляда в UV сетки (сетка-трапеция под кадр, поэтому штрих вдали мельче, как в перспективе).
   *  Неподвижна, но гладью-зеркалом вода не выглядит; большую волну дают нормали сетки. */
  private litSea(): Material {
    let map: Texture | undefined
    try {
      const W = 128
      const H = 256
      const px = new Uint8Array(W * H * 4)
      const hash = (x: number, y: number): number => {
        const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
        return h - Math.floor(h)
      }
      const noise = (x: number, y: number, wx: number): number => {
        const xi = Math.floor(x)
        const yi = Math.floor(y)
        const fx = x - xi
        const fy = y - yi
        const ux = fx * fx * (3 - 2 * fx)
        const uy = fy * fy * (3 - 2 * fy)
        const h = (a: number, b: number): number => hash(((a % wx) + wx) % wx, b)
        const top = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * ux
        const bot = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * ux
        return top + (bot - top) * uy
      }
      for (let j = 0; j < H; j++)
        for (let i = 0; i < W; i++) {
          // штрихи вытянуты по x (поперёк взгляда), две октавы; по x шум зациклен — без шва у краёв
          const n = 0.65 * noise(i / 16, j / 4, W / 16) + 0.35 * noise(i / 8, j / 2, W / 8)
          const v = Math.round(255 * Math.max(0, Math.min(1, 0.8 + 1.1 * (n - 0.5))))
          const o = (j * W + i) * 4
          px[o] = v
          px[o + 1] = v
          px[o + 2] = Math.min(255, v + 10)
          px[o + 3] = 255
        }
      map = Texture.fromPixels(W, H, px)
    } catch (e) {
      console.warn(`[water] ripple texture failed: ${String(e)}`)
    }
    return Material.lit({ color: WATER_COLOR, roughness: SEA.litRoughness, map })
  }

  /** Море — свой шейдер; пока не загрузился и если не загрузился (хост без .mat, ошибка сборки) — lit (без ряби:
   *  волну читают только нормали сетки), игра та же. Отказ — `[evt] water lit <ошибка> try=N` + console.warn и
   *  повтор через `SEA.retryMs` (на телефоне первый запуск после обновления иногда не отдавал шейдер — вода
   *  оставалась гладкой до перезапуска). Настроить загруженный — в try: ошибка в `set` не оставит полу-шейдер. */
  private loadSea(attempt: number): void {
    const fail = (e: unknown): void => {
      const why = String(e).slice(0, 80).replace(/\s+/g, "_")
      console.warn(`[water] shader load failed (try ${attempt}/${SEA.tries}): ${String(e)}`)
      evt("water", "lit", why, `try=${attempt}`)
      if (attempt < SEA.tries) setTimeout(() => this.loadSea(attempt + 1), SEA.retryMs * attempt)
    }
    Material.load(asset("../../assets/shaders/water.mat")).then((m) => {
      try {
        m.set("wkx", WAVE_SHAPE.kx)
        m.set("wkz", WAVE_SHAPE.kz)
        m.set("wa", WAVE_SHAPE.A)
        this.sea = m
        this.seaColors()
        this.seaWave(waveTime())
        this.seaFrame()
        this.water.material = m
        evt("water", "shader", `try=${attempt}`)
      } catch (e) {
        this.sea = null
        fail(e)
      }
    }, fail)
  }

  /** Цвета моря — атмосфера этапа (sRGB 0…1); зовётся из `applyAtmos` раз в `ATMOS_EVERY` кадров. */
  private seaColors(): void {
    const m = this.sea
    if (!m) return
    const a = this.atm
    const c = (v: readonly number[]): number[] => v.map((x) => Math.max(0, Math.min(1, x / 255)))
    m.set("deep", c(a.water))
    m.set("horizon", c(a.horizon))
    m.set("zenith", c(a.zenith))
    m.set("moonTint", c(a.moon))
  }

  /** Волна для нормалей шейдера — та же `waveFrame`, что двигает сетку; фазы свёрнуты в 0…2π. */
  private seaWave(t: number): void {
    const m = this.sea
    if (!m) return
    const f = this.wf
    const tau = Math.PI * 2
    const ph = this.seaPh
    for (let i = 0; i < WAVE_N; i++) ph[i] = ((f.ph[i] % tau) + tau) % tau
    m.set("wave", ph)
    m.set("shape", [f.amp, SEA.normalGain, SWELL.amp, 0])
    m.set("fade", [LAMP.z, WATER.fullTo, WATER.zeroAt, t])
  }

  /** Каждый кадр: пятно луча (за ним идут тёплые блики), луна, ветер, вспышка, туман, дождь. */
  private seaFrame(): void {
    const m = this.sea
    if (!m) return
    // в прологе блики идут за лучом пролога, а не за пятном игрока (#166)
    const s = beamAt()
    const w = weather.value
    // на рассвете луч гаснет (`beam.ts`) — гаснут и блики
    // луч упёрся в крышу или мол (#174, `beam-block.ts`): до воды он не доходит — свет в воде гаснет
    const reach = beamBlock(s.x, s.z) < 0.999 ? 0 : 1
    this.seaLit += ((daylight.value ? 0 : beamBright(lamp.value) * reach) - this.seaLit) * 0.08
    const lit = this.seaLit
    m.set("beam", [s.x, s.z, beamRadius(lamp.value, glass.value), lit * s.power])
    m.set("moon", [MOON_AT[0], MOON_AT[1], MOON_AT[2], Math.max(0, Math.min(1, this.atm.moonShow))])
    m.set("misc", [w.wind, Math.max(0, Math.min(1, this.flashNow)), w.fog, w.rain])
    // свет пятна в воде: в тумане, дождь и шторм мягче и шире (рассеяние), сила — `SEA.beamGain`
    m.set("lampFx", [Math.max(0, Math.min(1, Math.max(w.fog, 0.8 * w.rain, 0.7 * w.wind))), SEA.beamGain, 0, 0])
    // рассвет — как палитра, за `ATMOS_EASE` с; новая ночь — сразу 0 (атмосфера тоже прыгает в «тихо»)
    const dawn = phase.value === "dawn" || stage.value === "dawn" ? 1 : 0
    const dt = clock.dt > 0 ? clock.dt : 1 / 60
    this.seaDawn = phase.value === "night" && stage.value === "calm" ? 0 : this.seaDawn + (dawn - this.seaDawn) * (1 - Math.exp(-dt / ATMOS_EASE))
    m.set("dawn", this.seaDawn)
  }

  /** Постоянное для волны на сетке: на вершину и волну — sin и cos(k·p) и вес A × фильтр шага. Фильтр:
   *  волна, на длину которой у сетки здесь меньше ~5 шагов, плавно гаснет (к ~2 шагам — ноль) — на редких
   *  дальних рядах короткие волны не дают ступенек и муара, остаются длинные. */
  private prepareWave(): void {
    const R = WATER.rows
    const C = WATER.cols
    const n = (R + 1) * (C + 1)
    const B = this.base
    const S = WAVE_SHAPE
    this.ws = new Float32Array(n * WAVE_N)
    this.wc = new Float32Array(n * WAVE_N)
    this.wa = new Float32Array(n * WAVE_N)
    this.rg = new Float32Array(R + 1)
    this.waveRows = 0
    for (let r = 0; r <= R; r++) {
      const i0 = r * (C + 1)
      const zu = B[Math.max(0, r - 1) * (C + 1) * 3 + 1]
      const zd = B[Math.min(R, r + 1) * (C + 1) * 3 + 1]
      const hz = Math.abs(zd - zu) / (Math.min(R, r + 1) - Math.max(0, r - 1)) || 1
      this.rg[r] = B[i0 * 3 + 2]
      if (this.rg[r] > 0) this.waveRows = r + 1
      for (let c = 0; c <= C; c++) {
        const i = i0 + c
        const x = B[i * 3]
        const z = B[i * 3 + 1]
        const xl = B[(i0 + Math.max(0, c - 1)) * 3]
        const xr = B[(i0 + Math.min(C, c + 1)) * 3]
        const hx = Math.abs(xr - xl) / (Math.min(C, c + 1) - Math.max(0, c - 1)) || 1
        for (let w = 0; w < WAVE_N; w++) {
          const j = i * WAVE_N + w
          const p = S.kx[w] * x + S.kz[w] * z
          const kh = Math.abs(S.kx[w]) * hx + Math.abs(S.kz[w]) * hz
          this.ws[j] = Math.sin(p)
          this.wc[j] = Math.cos(p)
          this.wa[j] = S.A[w] * Math.max(0, Math.min(1, (0.9 * Math.PI - kh) / (0.5 * Math.PI)))
        }
      }
    }
  }

  /** Высоты — та же волна, что у лодок (`core/wave.ts`), нормали — её же производные, без проходов по
   *  соседям и без объектов. Ряды, где волна погашена (горизонт), не трогаем: они ровные с постройки. */
  private fillWater(t: number, wind: number): void {
    const C = WATER.cols
    const P = this.pos
    const N = this.nrm
    const f = waveFrame(t, wind, this.wf)
    const S = WAVE_SHAPE
    const fs = this.frS
    const fc = this.frC
    for (let w = 0; w < WAVE_N; w++) {
      fs[w] = Math.sin(f.ph[w])
      fc[w] = Math.cos(f.ph[w])
    }
    const gain = WATER.normalGain * f.amp
    for (let r = 0; r < this.waveRows; r++) {
      const g = this.rg[r]
      const i0 = r * (C + 1)
      for (let c = 0; c <= C; c++) {
        const i = i0 + c
        // sin/cos(k·p + ph) — через сумму углов: sin и cos k·p посчитаны заранее
        let y = 0
        let dx = 0
        let dz = 0
        for (let w = 0; w < WAVE_N; w++) {
          const j = i * WAVE_N + w
          const a = this.wa[j]
          y += a * (this.ws[j] * fc[w] + this.wc[j] * fs[w])
          const ca = a * (this.wc[j] * fc[w] - this.ws[j] * fs[w])
          dx += ca * S.kx[w]
          dz += ca * S.kz[w]
        }
        // огибающая зыби (`swell`) — пятнами выше и ниже; её собственный уклон мал, нормаль — по волне
        const m = swell(this.base[i * 3], this.base[i * 3 + 1], t) * g
        P[i * 3 + 1] = f.amp * y * m
        // n = (−dy/dx, 1, −dy/dz) × normalGain
        const nx = -gain * m * dx
        const nz = -gain * m * dz
        const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz)
        N[i * 3] = nx * inv
        N[i * 3 + 1] = inv
        N[i * 3 + 2] = nz * inv
      }
    }
  }

  private moveWater(t: number, wind: number): void {
    this.fillWater(t, wind)
    this.water.setGeometry(this.geo)
    this.seaWave(t)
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
      const s = beamAt()
      V3[0] = s.x - RAIN.windX * wk * 0.3
      V3[1] = 0
      V3[2] = s.z
      this.beamRain.position = V3
      // ящик — только при смене радиуса (ступенями по 0,2 м): `lamp` убывает каждый кадр
      const R = Math.round(beamRadius(lamp.value, glass.value) * 5) / 5
      if (R !== this.beamRainR) {
        this.beamRainR = R
        this.beamRain.shape = { type: "box", min: [-R * 0.8, 0.5, -R * 0.8], max: [R * 0.8, 9, R * 0.8] }
      }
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
    // ~4 px на экране в 300 м — зигзаг читается и на телефоне, а свечению есть где набрать bloom
    const W = FLASH.boltHalf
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
    this.sky.material.color = FLASH.skyColor + hex2(255 * Math.min(1, FLASH.sky * k + FLASH.peakSky * boost))
    this.veil.material.color = FLASH.veilColor + hex2(255 * Math.min(1, FLASH.veil * k + FLASH.peakVeil * boost))
    const boltOn = k > 0 && k >= this.strikePower * FLASH.bolt
    if (boltOn !== this.boltOn) {
      this.boltOn = boltOn
      this.bolt.visible = boltOn
    }
    if (was <= 0 && key > 0) evt("flash", "on")
    if (was > 0 && key === 0) evt("flash", "off")
  }
}
