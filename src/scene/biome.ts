// Биомы тропы: профиль каждого (палитра неба, тумана, света, земли и растительности) и где какой.
// Порядок участков — пляж → джунгли → луга → пляж…, длина участка — от сида (2–6 км), стык —
// плавный, BLEND метров: всё, что зависит от биома, смешивается по весу (`blendAt`), без «уровней».
// Всё считается по ПРОДВИЖЕНИЮ s (истинное, м; `path.ts`), а не по пути d: так кускам, рельефу и
// небу у героя хватает одной функции. Один сид — те же биомы на тех же метрах.
import { lerp, rng, smooth } from "./noise"

export type BiomeId = "beach" | "jungle" | "meadow"

export type Biome = {
  name: BiomeId
  /** Небо (skybox) — абсолютная яркость; туман — оттенок ambient (см. FogOptions.color). */
  sky: string
  fog: { color: string; density: number; start: number; heightFalloff: number }
  /** Яркость окружения (IBL), люкс: мягкие тени и яркость тумана. */
  ambient: number
  sun: { color: string; intensity: number; direction: [number, number, number] }
  /** Цвет воды (плоскость моря). Вне пляжа плоскость — дальняя земля цвета `ground.sand`. */
  water: string
  /** Земля по зонам: `sand` — основа биома (на пляже песок), `grass`/`grassDry` — пятна,
   *  `wet`/`seabed` — у воды и под ней (есть только там, где пляж опускает рельеф). */
  ground: { sand: string; sandLight: string; wet: string; seabed: string; trail: string; grass: string; grassDry: string }
  /** Где пятна травы: 1 — только справа (дюны пляжа), 2 — по обе стороны тропы. И сколько их:
   *  сдвиг порога шума (больше — гуще). */
  patches: { sides: 1 | 2; more: number }
  /** Растительность и камни (`flora.ts`); что из этого берёт вид — решает его меш. */
  flora: {
    trunk: string; trunkRing: string; leaf: string; leafLight: string; coconut: string
    bush: string; bushLight: string; flower: string; flowerAlt: string; flowerCore: string
    rock: string; rockDark: string; blade: string; vine: string
  }
}

const SUN_DIR: [number, number, number] = [-0.45, -0.75, -0.5]

export const BEACH: Biome = {
  name: "beach",
  sky: "#2a96e0",
  fog: { color: "#8fd0ff", density: 0.014, start: 20, heightFalloff: 0.06 },
  ambient: 28000,
  sun: { color: "#fff0d8", intensity: 110000, direction: SUN_DIR },
  water: "#4cbcc6",
  ground: {
    sand: "#f0d095",
    sandLight: "#f5dba8",
    wet: "#d2ae74",
    seabed: "#78c4be",
    trail: "#d8a86a",
    grass: "#86bd52",
    grassDry: "#bfc27e",
  },
  patches: { sides: 1, more: 0 },
  flora: {
    trunk: "#966640",
    trunkRing: "#764e30",
    leaf: "#46aa48",
    leafLight: "#68c454",
    coconut: "#6e4a2c",
    bush: "#4ea04c",
    bushLight: "#70ba5a",
    flower: "#ff7896",
    flowerAlt: "#ffd25a",
    flowerCore: "#fff3c0",
    rock: "#b0a698",
    rockDark: "#8c8478",
    blade: "#80ba50",
    vine: "#3f8c3c",
  },
}

/** Джунгли: густая влажная зелень, крупные листья, лианы; зеленоватый туман ближе к герою. */
export const JUNGLE: Biome = {
  name: "jungle",
  sky: "#2f98c4",
  fog: { color: "#8fd2b0", density: 0.02, start: 14, heightFalloff: 0.1 },
  ambient: 24000,
  sun: { color: "#f6ffd6", intensity: 100000, direction: SUN_DIR },
  water: "#3fa89a",
  ground: {
    sand: "#3f7a36",
    sandLight: "#4a873a",
    wet: "#3d6a32",
    seabed: "#5aa898",
    trail: "#a86c42",
    grass: "#2c6a30",
    grassDry: "#6a8432",
  },
  patches: { sides: 2, more: 0.18 },
  flora: {
    trunk: "#8a6a4a",
    trunkRing: "#6e5238",
    leaf: "#2f9a48",
    leafLight: "#4cb85a",
    coconut: "#6e4a2c",
    bush: "#3a9448",
    bushLight: "#5ab456",
    flower: "#ff5a3c",
    flowerAlt: "#ffb02e",
    flowerCore: "#ffe27a",
    rock: "#8f9a86",
    rockDark: "#6f7d68",
    blade: "#4aa646",
    vine: "#2e7a3a",
  },
}

/** Луга: светлое небо, трава и цветы, редкие круглые деревья. */
export const MEADOW: Biome = {
  name: "meadow",
  sky: "#4aaef2",
  fog: { color: "#cdeaff", density: 0.012, start: 24, heightFalloff: 0.05 },
  ambient: 30000,
  sun: { color: "#fff4dc", intensity: 112000, direction: SUN_DIR },
  water: "#5cc0d0",
  ground: {
    sand: "#84b854",
    sandLight: "#94c25e",
    wet: "#7aa64e",
    seabed: "#7cc4c0",
    trail: "#d2ae78",
    grass: "#68a644",
    grassDry: "#d0c77c",
  },
  patches: { sides: 2, more: 0.08 },
  flora: {
    trunk: "#8e6844",
    trunkRing: "#74543a",
    leaf: "#5eb04a",
    leafLight: "#80c858",
    coconut: "#6e4a2c",
    bush: "#5aa84c",
    bushLight: "#7cc25c",
    flower: "#ffffff",
    flowerAlt: "#b48cff",
    flowerCore: "#ffd23c",
    rock: "#b4ad9f",
    rockDark: "#938c80",
    blade: "#8cc456",
    vine: "#4e9a40",
  },
}

/** Порядок участков по кругу; участок 0 (старт тропы) — пляж. */
export const BIOMES: Biome[] = [BEACH, JUNGLE, MEADOW]

/** Средняя длина участка, м продвижения; граница k — в k·SPAN ± JITTER (длина 2–6 км). */
const SPAN = 4000
const JITTER = 1000
/** Ширина стыка, м: вес следующего биома растёт от 0 до 1 на этом отрезке вокруг границы. */
export const BLEND = 500

/** Начало участка k (k ≥ 1) — от сида; участок 0 начинается сразу (и всё, что позади старта, — он). */
const boundary = (seed: number, k: number): number =>
  k <= 0 ? -Infinity : k * SPAN + (rng(seed, 900000 + k)() * 2 - 1) * JITTER

/** Номер участка, в котором лежит s. */
const segmentAt = (seed: number, s: number): number => {
  let k = Math.max(0, Math.floor(s / SPAN))
  while (k > 0 && s < boundary(seed, k)) k--
  while (s >= boundary(seed, k + 1)) k++
  return k
}

export const biomeOfSegment = (k: number): Biome => BIOMES[((k % BIOMES.length) + BIOMES.length) % BIOMES.length]

/** Что на продвижении s: биом `a`, следующий `b` и вес `t` у `b` (0 — чистый `a`; вне стыка b = a). */
export type Blend = { a: Biome; b: Biome; t: number }

export const blendAt = (seed: number, s: number): Blend => {
  const k = segmentAt(seed, s)
  const here = biomeOfSegment(k)
  const half = BLEND / 2
  const start = boundary(seed, k)
  if (s < start + half) {
    const prev = biomeOfSegment(k - 1)
    return { a: prev, b: here, t: smooth(start - half, start + half, s) }
  }
  const end = boundary(seed, k + 1)
  if (s > end - half) return { a: here, b: biomeOfSegment(k + 1), t: smooth(end - half, end + half, s) }
  return { a: here, b: here, t: 0 }
}

/** Вес биома `id` на продвижении s, 0…1. */
export const weightOf = (bl: Blend, id: BiomeId): number =>
  (bl.a.name === id ? 1 - bl.t : 0) + (bl.b.name === id ? bl.t : 0)

/** Ближайшая граница участков после s (продвижение, м) — для отладочного прыжка и тестов. */
export const nextBoundary = (seed: number, s: number): number => boundary(seed, segmentAt(seed, s) + 1)

// ── смешанный профиль (небо, туман, свет — у героя) ─────────────────────────────────────────────

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1, 7), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const hex2 = (v: number): string => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")
/** Смешать два цвета #rrggbb. */
export const mixColor = (a: string, b: string, t: number): string => {
  if (t <= 0 || a === b) return a
  if (t >= 1) return b
  const x = rgb(a), y = rgb(b)
  return "#" + hex2(lerp(x[0], y[0], t)) + hex2(lerp(x[1], y[1], t)) + hex2(lerp(x[2], y[2], t))
}

/** Атмосфера биома `bl`: небо, туман, окружение и солнце — смешаны по весу. Имя — доминирующего. */
export type Atmosphere = Pick<Biome, "sky" | "fog" | "ambient" | "sun" | "water"> & { name: BiomeId; ground: string }

export const atmosphereOf = (bl: Blend): Atmosphere => {
  const { a, b, t } = bl
  return {
    name: t < 0.5 ? a.name : b.name,
    sky: mixColor(a.sky, b.sky, t),
    fog: {
      color: mixColor(a.fog.color, b.fog.color, t),
      density: lerp(a.fog.density, b.fog.density, t),
      start: lerp(a.fog.start, b.fog.start, t),
      heightFalloff: lerp(a.fog.heightFalloff, b.fog.heightFalloff, t),
    },
    ambient: lerp(a.ambient, b.ambient, t),
    sun: {
      color: mixColor(a.sun.color, b.sun.color, t),
      intensity: lerp(a.sun.intensity, b.sun.intensity, t),
      direction: a.sun.direction,
    },
    water: mixColor(a.water, b.water, t),
    ground: mixColor(a.ground.sand, b.ground.sand, t),
  }
}

/** Профиль чистого биома на продвижении s (для того, у чего нет смешивания: меши флоры). */
export const biomeAt = (seed: number, s: number): Biome => {
  const bl = blendAt(seed, s)
  return bl.t < 0.5 ? bl.a : bl.b
}
