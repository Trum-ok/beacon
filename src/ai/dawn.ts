// Записки капитанов и журнал смотрителя: на событие `dawn` — один вызов `dawn.server.ts`, фоллбэк на
// любую ошибку. Единственный писатель `dawnNotes` (`core/state.ts`).
// Сервер закрывает `AiError`; здесь — всё, что ломается по дороге: offline (status 0), 500, 429
// транспорта и таймаут. Игра ИИ не ждёт: итог на экране сразу, записки догружаются; ответ,
// опоздавший к следующей ночи, выбрасывается.
import { bus } from "../core/events"
import type { DawnNotes, NightReport } from "../core/report"
import { dawnNotes, phase, report } from "../core/state"
import { writeDawn } from "./dawn.server"
import { fallbackDawn } from "./notes"

/** Дольше ответа не ждём: дальше — заготовка, поздний ответ выбрасываем. */
export const AI_TIMEOUT_MS = 8000

/** Лимит платформы: один запрос ИИ раз в 5 с с устройства (иначе `busy`). Чаще — сразу заготовка. */
export const AI_MIN_GAP_MS = 5000

let lastAskMs = -Infinity

const fallback = (r: NightReport): DawnNotes => ({ ...fallbackDawn(r), source: "fallback" })

/** Записки для итога ночи. Никогда не бросает и не висит дольше `AI_TIMEOUT_MS`. */
export const dawnFor = async (r: NightReport): Promise<DawnNotes> => {
  const now = Date.now()
  if (now - lastAskMs < AI_MIN_GAP_MS) {
    console.log("[ai] dawn client-fallback: rate")
    return fallback(r)
  }
  lastAskMs = now

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), AI_TIMEOUT_MS)
  })
  try {
    const res = await Promise.race([writeDawn(r), timeout])
    if (!res) {
      console.log("[ai] dawn client-fallback: timeout")
      return fallback(r)
    }
    console.log(`[ai] dawn source=${res.source}${res.reason ? " reason=" + res.reason : ""}`)
    return { notes: res.notes ?? [], log: res.log || fallback(r).log, source: res.source }
  } catch (e) {
    // offline (0), 500 (invalid / наш баг), 429 транспорта, и AiError, если сервер его не поймал
    const why = e instanceof RpcError ? `${e.status}${e.ai ? " " + e.ai : ""}` : String(e)
    console.log(`[ai] dawn client-fallback: ${why}`)
    return fallback(r)
  } finally {
    clearTimeout(timer)
  }
}

/** Подписка на `dawn` → `dawnNotes`; на `night` — обнулить (иначе мелькнут прошлые записки). Подключает `src/boot.ts`. */
export const installDawnNotes = (): void => {
  let night = 0 // номер ночи: ответ, пришедший после «Ещё ночь», выбрасываем
  bus.on("night", () => {
    night++
    dawnNotes.value = null
  })
  bus.on("dawn", () => {
    const r = report.value
    if (!r) return
    const mine = night
    dawnFor(r).then((notes) => {
      if (mine !== night || phase.value !== "dawn") {
        console.log("[ai] dawn late")
        return
      }
      dawnNotes.value = notes
      console.log(`[ai] dawn notes=${notes.notes.length} source=${notes.source}`)
    })
  })
}
