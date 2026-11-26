// Мысль героя на привале — ОБРАЗЕЦ серверного вызова ИИ (все остальные пишутся так же):
//   1. эндпоинт = `export async function` в `*.server.ts`, аргументы — простые JSON-значения;
//   2. `ai.send<T>({ … })` прямо на глобальном `ai` (без обёрток — иначе схема `T` не вшивается);
//   3. ответ модели чистится (длины, пустые строки) — у типа нет диапазонов;
//   4. `AiError` → заготовка + причина; `invalid` — наш баг, бросаем (500, текст в логе сервера).
// Клиент (`thought.ts`) добавляет свой фоллбэк: offline, 500, 429 транспорта и таймаут.
// Локально (`lecodes dev/test/call/render`) ИИ всегда `unavailable` — настоящий ответ только на le.codes.
import { cleanLine, cleanThought, fallbackThought, type CampThought, type Sourced } from "./camp"

/** Кто говорит и как. Doc-комментарии типа модель не видит — всё, что важно, здесь. */
const SYSTEM = [
  "Ты — голос маленького путника из игры «Потихоньку».",
  "Он идёт по бесконечной тропе, пока рядом работает человек.",
  "Сейчас человек взял телефон в руки, и путник присел у костра — у них общий привал.",
  "",
  "Напиши, о чём путник думает вслух: одна или две короткие фразы, каждая до 60 символов.",
  "По-русски, от первого лица, просто и тепло, немногословно; лёгкий юмор — можно.",
  "Темы: дорога, костёр, погода, отдых, мелочи вокруг, то, что вы с человеком вместе.",
  "",
  "Нельзя: мотивационные лозунги, советы, оценки («молодец», «продуктивно», «так держать»),",
  "вопросы, восклицательные знаки, эмодзи, кавычки, обращение по имени.",
  "Задачу человека можно упомянуть мимоходом и по-доброму или не упоминать вовсе —",
  "без советов по ней и без оценки, как она идёт.",
].join("\n")

/** Контекст привала словами. Задача — данные человека: в одну строку и коротко. */
const describe = (km: number, task: string): string => {
  const dist = km > 0 ? `Пройдено за сегодня: ${km.toFixed(1)} км.` : "Только что вышли в путь."
  const t = cleanLine(task, 120)
  return t ? `${dist}\nЧеловек сейчас работает над: ${t}` : `${dist}\nНад чем работает человек, он не сказал.`
}

/**
 * Мысль для привала. `n` — номер заготовки на случай фоллбэка (клиент выбирает тот же номер).
 * Никогда не отвечает ошибкой ИИ: на любой `AiError`, кроме `invalid`, — заготовка с `reason`.
 */
export async function thinkAtCamp(km: number, task: string, n: number): Promise<Sourced<CampThought>> {
  const fallback = fallbackThought(n, task)
  try {
    const { data } = await ai.send<CampThought>({
      system: SYSTEM,
      text: describe(Math.max(0, km), task),
      maxTokens: 200, // две короткие строки JSON — с запасом
    })
    const thought = cleanThought(data)
    if (!thought) return { data: fallback, source: "fallback", reason: "empty" }
    return { data: thought, source: "ai" }
  } catch (e) {
    if (e instanceof AiError && e.code !== "invalid") {
      console.log(`[ai] thinkAtCamp: fallback (${e.code})`)
      return { data: fallback, source: "fallback", reason: e.code }
    }
    throw e
  }
}
