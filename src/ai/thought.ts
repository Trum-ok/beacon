// Мысль героя на привале — клиентская сторона образца вызова ИИ.
// Сервер (`thought.server.ts`) закрывает `AiError`; здесь — всё, что ломается по дороге: offline
// (status 0), 500, 429 транспорта и таймаут. Герой никогда не ждёт ИИ: привал идёт своим ходом,
// мысль появляется, когда готова, а опоздавший ответ выбрасывается. Показ — ui по `bus` "thought".
import { clock } from "../core/clock"
import { bus, evt } from "../core/events"
import { mode, sessionDistance, task } from "../core/state"
import { fallbackThought, type CampContext, type CampThought } from "./camp"
import { thinkAtCamp } from "./thought.server"

export { FALLBACK_THOUGHTS, type CampContext, type CampThought } from "./camp"

/** Дольше ответа не ждём: дальше — заготовка, поздний ответ выбрасываем. С `ASK_AFTER_MS` мысль
 *  готова не позже ~3 с от начала привала, показ — когда герой сел (~1,3 с). */
export const AI_TIMEOUT_MS = 2500

/** Привал короче этого — не повод думать вслух (и тратить запрос). Герой как раз садится. */
export const ASK_AFTER_MS = 700

/** Лимит платформы: один запрос ИИ раз в 5 с с устройства (иначе `busy`). Чаще — сразу заготовка. */
export const AI_MIN_GAP_MS = 5000

/**
 * Как часто герой думает вслух: на первом привале сессии — всегда (всё ключевое — в первую минуту),
 * дальше — не чаще раза в 8 минут ИГРОВОГО времени (`clock.now`, идёт и на привале). При ×1 это
 * «иногда», когда человек часто берёт телефон; при ускорении ×60 для показа — раз в ~8 с, то есть
 * примерно каждый второй привал. Не вероятность: правило предсказуемо и проверяется тестом.
 */
export const THOUGHT_EVERY_S = 8 * 60

let asked = 0 // сколько мыслей запрошено за сессию — номер заготовки, без повторов подряд
let lastAskMs = -Infinity // Date.now() последнего запроса к ИИ
let lastShownAt = -Infinity // clock.now последней показанной мысли

/** Мысль для привала. Никогда не бросает и не висит дольше `AI_TIMEOUT_MS`. */
export const campThought = async (ctx: CampContext): Promise<CampThought> => {
  const n = asked++
  const fallback = fallbackThought(n, ctx.task)
  const now = Date.now()
  if (now - lastAskMs < AI_MIN_GAP_MS) {
    console.log("[ai] thought client-fallback: rate")
    return fallback
  }
  lastAskMs = now

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), AI_TIMEOUT_MS)
  })
  try {
    const r = await Promise.race([thinkAtCamp(ctx.km, ctx.task, n), timeout])
    if (!r) {
      console.log("[ai] thought client-fallback: timeout")
      return fallback
    }
    console.log(`[ai] thought source=${r.source}${r.reason ? " reason=" + r.reason : ""}`)
    return r.data
  } catch (e) {
    // сюда — offline (0), 500 (invalid / наш баг), 429 транспорта, и AiError, если сервер его не поймал
    const why = e instanceof RpcError ? `${e.status}${e.ai ? " " + e.ai : ""}` : String(e)
    console.log(`[ai] thought client-fallback: ${why}`)
    return fallback
  } finally {
    clearTimeout(timer)
  }
}

/** Пора ли думать вслух на этом привале (см. `THOUGHT_EVERY_S`). */
const isTimeToThink = (): boolean => clock.now - lastShownAt >= THOUGHT_EVERY_S

/** Подписка: в начале привала (не каждого) — мысль → `[evt] thought N` и `bus` "thought".
 *  Запрос уходит, пока герой идёт к огню; показ — только когда он сел (`bus` "sit"): готовая раньше
 *  мысль ждёт (`[evt] thought wait-sit`), положили телефон до того — не показывается (`thought late`).
 *  Герой ничего не ждёт: ни посадка, ни уход с привала от мысли не зависят. */
export const wireAi = (): void => {
  let camp = 0 // номер привала: ответ, пришедший после ухода с привала, выбрасываем
  let seated = false // герой сидит у огня
  let waiting: (() => void) | null = null // готовая мысль ждёт, пока герой сядет

  bus.on("sit", (s) => {
    seated = s
    if (!s || !waiting) return
    const show = waiting
    waiting = null
    show()
  })

  bus.on("mode", (to, from) => {
    if (waiting) {
      waiting = null
      evt("thought", "late")
    }
    if (from === "start") {
      // новая сессия
      asked = 0
      lastShownAt = -Infinity
    }
    if (to !== "camp") return
    const mine = ++camp
    if (!isTimeToThink()) {
      evt("thought", "skip", `${Math.round(clock.now - lastShownAt)}s`)
      return
    }
    // Короткое касание (глянул и положил) запрос не тратит: спрашиваем, если привал продлился.
    setTimeout(() => {
      if (mine !== camp || mode.value !== "camp") return
      campThought({ km: sessionDistance.value / 1000, task: task.value }).then((t) => {
        if (mine !== camp || mode.value !== "camp") {
          evt("thought", "late")
          return
        }
        const show = (): void => {
          lastShownAt = clock.now
          evt("thought", t.lines.length)
          bus.emit("thought", t.lines)
        }
        if (seated) show()
        else {
          evt("thought", "wait-sit")
          waiting = show
        }
      })
    }, ASK_AFTER_MS)
  })
}
