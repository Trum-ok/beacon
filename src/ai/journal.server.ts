// Запись в журнал за сессию — серверный вызов ИИ по образцу `thought.server.ts`:
// `ai.send<JournalEntry>` прямо на глобальном `ai`, ответ чистится, на `AiError` — заготовка с
// причиной; `invalid` — наш баг, бросаем (500). Клиент (`journal.ts`) добавляет свой фоллбэк.
// Локально (`lecodes dev/test/call/render`) ИИ всегда `unavailable` — настоящий ответ только на le.codes.
import type { Sourced } from "./camp"
import { cleanJournal, describeJournal, fallbackJournal, type JournalEntry } from "./journal-shared"

/** Кто пишет и как. Doc-комментарии типа модель не видит — всё, что важно, здесь. */
const SYSTEM = [
  "Ты — голос маленького путника из игры «Потихоньку».",
  "Он шёл по бесконечной тропе, пока рядом работал человек. Сейчас человек закончил,",
  "и путник разбил лагерь там, где они остановились. Он пишет короткую запись в походный журнал.",
  "",
  "title — заголовок записи: 2–5 слов, без точки в конце.",
  "text — 2–3 коротких предложения, всего до 250 символов: где шли, что было вокруг, как сейчас в лагере.",
  "По-русски, от первого лица, просто и тепло, немногословно; лёгкий юмор — можно.",
  "Километры, если упоминаешь, — ровно как в данных.",
  "",
  "Нельзя: мотивационные лозунги, советы, оценки («молодец», «продуктивно», «так держать»),",
  "оценка того, сколько прошли или сделали, вопросы, восклицательные знаки, эмодзи, обращение по имени.",
  "Задачу человека можно упомянуть мимоходом и по-доброму или не упоминать вовсе —",
  "без советов по ней и без оценки, как она идёт.",
].join("\n")

/**
 * Запись журнала. `n` — номер заготовки на случай фоллбэка (клиент выбирает тот же номер).
 * Никогда не отвечает ошибкой ИИ: на любой `AiError`, кроме `invalid`, — заготовка с `reason`.
 */
export async function writeJournal(km: number, biomes: string[], task: string, n: number): Promise<Sourced<JournalEntry>> {
  const ctx = { km: Math.max(0, km), biomes, task }
  const fallback = fallbackJournal(ctx, n)
  try {
    const { data } = await ai.send<JournalEntry>({
      system: SYSTEM,
      text: describeJournal(ctx),
      maxTokens: 400, // заголовок и три коротких предложения JSON — с запасом
    })
    const entry = cleanJournal(data)
    if (!entry) return { data: fallback, source: "fallback", reason: "empty" }
    return { data: entry, source: "ai" }
  } catch (e) {
    if (e instanceof AiError && e.code !== "invalid") {
      console.log(`[ai] writeJournal: fallback (${e.code})`)
      return { data: fallback, source: "fallback", reason: e.code }
    }
    throw e
  }
}
