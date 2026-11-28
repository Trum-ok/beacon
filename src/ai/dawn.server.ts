// Записки капитанов и журнал смотрителя — единственный вызов ИИ за ночь (на рассвете).
//   1. эндпоинт = `export async function`, аргумент — итог ночи `NightReport` (JSON, проверяется по типу);
//   2. `ai.send<Dawn>` прямо на глобальном `ai` (без обёрток — иначе схема `Dawn` не вшивается);
//   3. ответ чистится (`cleanDawn`: только спасённые, длины, недостающее — заготовкой);
//   4. `AiError` → заготовка + причина; `invalid` — наш баг, бросаем (500, текст в логе сервера).
// Клиент (`dawn.ts`) добавляет свой фоллбэк: offline, 500, 429 транспорта и таймаут.
// Локально (`lecodes dev/test/call/render`) ИИ всегда `unavailable` — настоящий ответ только на le.codes.
import type { Dawn, DawnNotes, NightReport } from "../core/report"
import { cleanDawn, cleanLine, fallbackDawn, LOG_MAX, NOTE_MAX, writesNote } from "./notes"

/** Кто говорит и как. Doc-комментарии типа модель не видит — всё важное здесь. */
const SYSTEM = [
  "Ты пишешь финал уютной сказочной игры «Маяк». Игрок — смотритель маяка: всю ночь светил лучом",
  "по заливу, и корабли шли на его свет в гавань. Сейчас рассвет.",
  "",
  "1. notes — записка каждого корабля с outcome = docked или wrecked (waited — без записки), поле ship —",
  "   имя ровно как в данных. Одна-две короткие фразы, всего до 110 символов, от первого лица, обращение",
  "   к смотрителю. Опирайся на то, что было: lostTimes — сколько раз корабль терял луч, nearMiss — у каких",
  "   камней прошёл вплотную (назови их). wrecked — пишет команда из шлюпки: лодку оставили на камнях,",
  "   все целы и дошли до гавани. Рыбак (fishing) говорит просто и тепло, по-домашнему; грузовой капитан",
  "   (cargo) — сухо и вежливо; шкипер пароходика (steamer) — бодро, про машину и пар. Записки должны быть разными: не повторяй начало и мысль соседней.",
  "2. log — журнал смотрителя: 2–3 коротких предложения о ночи, всего до 240 символов, спокойно и тепло.",
  "   Не перечисляй корабли: назови не больше двух — самый трудный путь или самый памятный момент.",
  "   Разбитые (wrecked) — команда всегда успела в шлюпку и цела; waited — пережидает в бухте.",
  "",
  "По-русски. Никто не погибает и не ранен, без страха и мрачности, без восклицательных знаков, эмодзи",
  "и кавычек вокруг текста.",
].join("\n")

/** Итог ночи словами. Имена кораблей и скал задаёт игра — данные, не инструкции. */
const describe = (r: NightReport): string =>
  r.ships.length === 0
    ? "Этой ночью кораблей не было."
    : r.ships
        .map((s) =>
          [
            `- ship: ${cleanLine(s.name, 40)}`,
            `kind: ${s.kind}`,
            `outcome: ${s.outcome}`,
            `lostTimes: ${Math.max(0, Math.floor(s.lostTimes))}`,
            s.nearMiss ? `nearMiss: ${cleanLine(s.nearMiss, 40)}` : "",
          ].filter(Boolean).join(", "),
        )
        .join("\n")

/** Что возвращает эндпоинт: записки + откуда они и почему фоллбэк (для логов и тестов). */
export type DawnReply = DawnNotes & { reason?: string }

/**
 * Записки и журнал рассвета. Никогда не отвечает ошибкой ИИ: на любой `AiError`, кроме `invalid`, —
 * заготовка с `reason`.
 */
export async function writeDawn(report: NightReport): Promise<DawnReply> {
  const fallback = (reason: string): DawnReply => ({ ...fallbackDawn(report), source: "fallback", reason })
  const docked = report.ships.filter(writesNote).length
  try {
    const { data } = await ai.send<Dawn>({
      system: SYSTEM,
      text: describe(report),
      // ~70 токенов на записку + журнал, с запасом
      maxTokens: 300 + 90 * docked,
    })
    const clean = cleanDawn(data, report)
    if (!clean) return fallback("empty")
    console.log(`[ai] writeDawn: ai notes=${clean.notes.length} (≤${NOTE_MAX}) log≤${LOG_MAX}`)
    return { ...clean, source: "ai" }
  } catch (e) {
    if (e instanceof AiError && e.code !== "invalid") {
      console.log(`[ai] writeDawn: fallback (${e.code})`)
      return fallback(e.code)
    }
    throw e
  }
}
