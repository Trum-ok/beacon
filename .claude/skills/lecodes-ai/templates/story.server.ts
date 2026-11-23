// story.server.ts — бэкенд. Каждый export async function — эндпоинт (`story.server.ts#planLeg`).
import {
  BIOMES, LANDMARKS, fallbackJournal, fallbackPlan, fallbackThought,
  type CampThought, type JournalEntry, type LegPlan, type Sourced,
} from "./story"

const VOICE =
  "Ты — голос героя пешего похода. Пиши по-русски, коротко, от первого лица, без пафоса и эмодзи. " +
  "Каждая строка — не длиннее 80 символов."

// AiError → заготовка; "invalid" — ошибка НАШЕГО запроса: пусть падает громко (500, лог сервера).
const fallbackOrThrow = <T>(e: unknown, what: string, fallback: T): Sourced<T> => {
  if (e instanceof AiError && e.code !== "invalid") {
    console.log(`[ai] ${what}: fallback (${e.code})`)
    return { data: fallback, source: "fallback", reason: e.code }
  }
  throw e
}

const line = (s: string, max = 120) => s.replace(/\s+/g, " ").trim().slice(0, max)
const only = <T extends string>(catalog: readonly T[], xs: readonly string[], max: number): T[] =>
  [...new Set(xs)].filter((x): x is T => (catalog as readonly string[]).includes(x)).slice(0, max)

/** Обрезать ответ модели до каталогов и длин; пусто или мусор — заготовка. */
const cleanPlan = (p: LegPlan, seed: number): LegPlan => {
  const fb = fallbackPlan(seed)
  const biomes = only(BIOMES, p.biomes, 4)
  const landmarks = only(LANDMARKS, p.landmarks, 3)
  const scenes = p.scenes
    .filter((s) => BIOMES.includes(s.biome) && line(s.line) !== "")
    .map((s) => ({ biome: s.biome, landmark: s.landmark && LANDMARKS.includes(s.landmark) ? s.landmark : null, line: line(s.line) }))
    .slice(0, 6)
  if (biomes.length === 0 || scenes.length === 0) return fb
  return { mood: p.mood, weather: p.weather, biomes, landmarks, scenes, ...(p.finish ? { finish: line(p.finish) } : {}) }
}

export async function planLeg(seed: number, hint: string): Promise<Sourced<LegPlan>> {
  try {
    // Писать ИМЕННО так: ai.send<Тип>({...}) на глобальном ai — compile вшивает схему типа в этот вызов.
    const { data } = await ai.send<LegPlan>({
      system: VOICE + " Ты задаёшь характер участка пути: настроение, погоду, 2–4 биома, 1–3 ориентира, 3–5 сцен.",
      text: `Сессия ${seed}. Пожелание игрока: ${line(hint, 200) || "нет"}`,
      maxTokens: 1200,
    })
    return { data: cleanPlan(data, seed), source: "ai" }
  } catch (e) {
    return fallbackOrThrow(e, "planLeg", fallbackPlan(seed))
  }
}

export async function campThought(seed: number, mood: string): Promise<Sourced<CampThought>> {
  try {
    const { data } = await ai.send<CampThought>({
      system: VOICE + " Герой на привале думает вслух: 2–3 строки.",
      text: `Настроение дня: ${line(mood, 40)}`,
      maxTokens: 300,
    })
    const lines = data.lines.map((s) => line(s, 80)).filter(Boolean).slice(0, 3)
    return lines.length ? { data: { lines }, source: "ai" } : { data: fallbackThought(seed), source: "fallback", reason: "empty" }
  } catch (e) {
    return fallbackOrThrow(e, "campThought", fallbackThought(seed))
  }
}

export async function journalEntry(seed: number, summary: string): Promise<Sourced<JournalEntry>> {
  try {
    const { data } = await ai.send<JournalEntry>({
      system: VOICE + " Запись в дневнике в конце дня: заголовок до 5 слов, текст до 400 символов.",
      text: line(summary, 2000),
      maxTokens: 600,
    })
    if (!line(data.title) || !line(data.text)) return { data: fallbackJournal(seed), source: "fallback", reason: "empty" }
    return { data: { title: line(data.title, 60), text: line(data.text, 400) }, source: "ai" }
  } catch (e) {
    return fallbackOrThrow(e, "journalEntry", fallbackJournal(seed))
  }
}
