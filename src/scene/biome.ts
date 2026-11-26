// Профиль биома: палитра неба, тумана, света, земли и растительности — одна таблица на биом.
// Пока биом один (пляж); смешивание соседних по дистанции — позже (DESIGN.md → «Переходы»).

export type Biome = {
  name: string
  /** Небо (skybox) — абсолютная яркость; туман — оттенок ambient (см. FogOptions.color). */
  sky: string
  fog: { color: string; density: number; start: number; heightFalloff: number }
  /** Яркость окружения (IBL), люкс: мягкие тени и яркость тумана. */
  ambient: number
  sun: { color: string; intensity: number; direction: [number, number, number] }
  /** Цвет воды (плоскость моря). */
  water: string
  /** Земля по зонам. */
  ground: { sand: string; sandLight: string; wet: string; seabed: string; trail: string; grass: string; grassDry: string }
  /** Растительность и камни (`flora.ts`). */
  flora: {
    trunk: string; trunkRing: string; leaf: string; leafLight: string; coconut: string
    bush: string; bushLight: string; flower: string; rock: string; rockDark: string; blade: string
  }
}

export const BEACH: Biome = {
  name: "beach",
  sky: "#2a96e0",
  fog: { color: "#8fd0ff", density: 0.014, start: 20, heightFalloff: 0.06 },
  ambient: 28000,
  sun: { color: "#fff0d8", intensity: 110000, direction: [-0.45, -0.75, -0.5] },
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
  flora: {
    trunk: "#966640",
    trunkRing: "#764e30",
    leaf: "#46aa48",
    leafLight: "#68c454",
    coconut: "#6e4a2c",
    bush: "#4ea04c",
    bushLight: "#70ba5a",
    flower: "#ff7896",
    rock: "#b0a698",
    rockDark: "#8c8478",
    blade: "#80ba50",
  },
}

/** Текущий биом. Смена и смешивание — позже. */
export const biomeAt = (_d: number): Biome => BEACH
