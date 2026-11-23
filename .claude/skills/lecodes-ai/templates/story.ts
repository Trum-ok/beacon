// story.ts — ОБЩИЙ модуль (не .server.ts): типы ответа ИИ, каталоги и заготовки-фоллбэки.
// Его импортируют и сервер (story.server.ts), и приложение (main.ts): фоллбэк есть по обе стороны.

// Каталоги — `as const`-массивы; тип = union литералов. Модель видит его как enum JSON-схемы.
export const MOODS = ["calm", "tense", "wistful", "joyful"] as const
export const WEATHERS = ["clear", "fog", "rain", "wind", "snow"] as const
export const BIOMES = ["forest", "meadow", "river", "ridge", "swamp"] as const
export const LANDMARKS = ["old_bridge", "chapel", "cairn", "hut", "spring"] as const

export type Mood = (typeof MOODS)[number]
export type Weather = (typeof WEATHERS)[number]
export type Biome = (typeof BIOMES)[number]
export type Landmark = (typeof LANDMARKS)[number]

// Типы ответа: только JSON (string/number/boolean/null, массивы, объекты, union литералов, `?`).
// Без Date, Record<string,…>, кортежей, рекурсии, дженериков. Верх — всегда объект.
export type Scene = { biome: Biome, landmark: Landmark | null, line: string }
export type LegPlan = {
  mood: Mood
  weather: Weather
  biomes: Biome[]
  landmarks: Landmark[]
  scenes: Scene[]
  finish?: string
}
export type CampThought = { lines: string[] }
export type JournalEntry = { title: string, text: string }

// Что видит клиент: откуда пришло и почему фоллбэк (для логов/тестов, не для героя).
export type Sourced<T> = { data: T, source: "ai" | "fallback", reason?: string }

// Заготовки. Детерминированно по seed — тест и повтор дают одно и то же.
const pick = <T>(list: readonly T[], seed: number): T => list[Math.abs(Math.floor(seed)) % list.length]

const PLANS: LegPlan[] = [
  {
    mood: "calm", weather: "clear", biomes: ["meadow", "forest"], landmarks: ["spring"],
    scenes: [
      { biome: "meadow", landmark: null, line: "Трава по колено, и никуда не надо спешить." },
      { biome: "forest", landmark: "spring", line: "Родник. Вода такая холодная, что звенит в зубах." },
    ],
  },
  {
    mood: "tense", weather: "fog", biomes: ["swamp", "ridge"], landmarks: ["cairn"],
    scenes: [
      { biome: "swamp", landmark: null, line: "Туман съел тропу. Иду по кочкам наугад." },
      { biome: "ridge", landmark: "cairn", line: "Тур из камней. Кто-то шёл здесь до меня." },
    ],
  },
]
const THOUGHTS: string[][] = [
  ["Костёр трещит.", "Завтра будет легче."],
  ["Ноги гудят.", "Зато небо чистое."],
]
const JOURNALS: JournalEntry[] = [
  { title: "День на тропе", text: "Шёл, смотрел, дышал. Этого хватило." },
]

export const fallbackPlan = (seed: number): LegPlan => pick(PLANS, seed)
export const fallbackThought = (seed: number): CampThought => ({ lines: pick(THOUGHTS, seed) })
export const fallbackJournal = (seed: number): JournalEntry => pick(JOURNALS, seed)
