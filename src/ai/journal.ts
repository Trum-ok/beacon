// Запись в журнал за сессию — клиентская сторона, по образцу `thought.ts`.
// Сервер (`journal.server.ts`) закрывает `AiError`; здесь — offline (status 0), 500, 429 транспорта
// и таймаут. Лагерь и карточка итога ИИ не ждут: запрос уходит на входе в финиш, пока герой идёт к
// огню; не успел за `JOURNAL_TIMEOUT_MS` — заготовка. Готовая запись сохраняется в журнал
// (`core/journal.ts`) и уходит в ui по `bus` "journal". Логи: `[ai] journal source=…`,
// `[evt] journal ai|fallback`, `[evt] journal late` (ушли из лагеря раньше — запись всё равно в журнале).
import { bus, evt } from "../core/events"
import { appendJournal, loadJournal } from "../core/journal"
import { mode, sessionBiomes, sessionDistance, task } from "../core/state"
import { fallbackJournal, type JournalContext, type JournalEntry } from "./journal-shared"
import { writeJournal } from "./journal.server"

/** Дольше ответа не ждём: дальше — заготовка, поздний ответ выбрасываем. Герой садится за ~1,5–2,5 с —
 *  к этому времени запись почти всегда готова. */
export const JOURNAL_TIMEOUT_MS = 3000

/** После «Закончить» герой ещё останавливается (`STOP_TIME` в `scene/hero.ts`) — ждём, потом считаем км. */
const SETTLE_MS = 450

/** Запись журнала. Никогда не бросает и не висит дольше `JOURNAL_TIMEOUT_MS`. */
export const journalEntry = async (ctx: JournalContext, n: number): Promise<{ entry: JournalEntry; ai: boolean }> => {
  const fallback = { entry: fallbackJournal(ctx, n), ai: false }
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), JOURNAL_TIMEOUT_MS)
  })
  try {
    const r = await Promise.race([writeJournal(ctx.km, ctx.biomes, ctx.task, n), timeout])
    if (!r) {
      console.log("[ai] journal client-fallback: timeout")
      return fallback
    }
    console.log(`[ai] journal source=${r.source}${r.reason ? " reason=" + r.reason : ""}`)
    return { entry: r.data, ai: r.source === "ai" }
  } catch (e) {
    const why = e instanceof RpcError ? `${e.status}${e.ai ? " " + e.ai : ""}` : String(e)
    console.log(`[ai] journal client-fallback: ${why}`)
    return fallback
  } finally {
    clearTimeout(timer)
  }
}

/** Подписка: вход в финиш → запись журнала → в `localStorage` и `bus` "journal". */
export const wireJournal = (): void => {
  let finishes = 0 // номер финиша: ответ после «Ещё путь» не показываем
  bus.on("mode", (to) => {
    if (to !== "finish") return
    const mine = ++finishes
    // герой ещё останавливается (~0,35 с) — путь дописываем после, чтобы км в записи и на карточке совпали
    setTimeout(() => write(mine), SETTLE_MS)
  })

  const write = (mine: number): void => {
    const ctx: JournalContext = {
      km: Math.round(sessionDistance.value) / 1000,
      biomes: [...sessionBiomes.value],
      task: task.value,
    }
    // номер заготовки — по числу записей: от сессии к сессии текст разный, в тесте — первый
    journalEntry(ctx, loadJournal().length).then(({ entry, ai }) => {
      appendJournal({ date: new Date().toISOString(), km: ctx.km, biomes: ctx.biomes, task: ctx.task, ...entry })
      evt("journal", ai ? "ai" : "fallback")
      if (mine !== finishes || mode.value !== "finish") {
        evt("journal", "late")
        return
      }
      bus.emit("journal", entry)
    })
  }
}
