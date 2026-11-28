// Фонарик телефона (плагин `torch`, #104): телефон в руках — фонарь маяка, и на ответ кораблю вспышкой
// настоящий светодиод на обороте тоже вспыхивает; на молнию — короткое мигание по её силе. Больше
// ничего: постоянно фонарик не горит.
//
// Время вспышки — игровые секунды (`clock.now`, гасим по кадрам ночи через `nightTime`): тот же сид →
// те же строки лога `[evt] torch on|off … f=…`, по ним ролик рисует вспышку у телефона. Лог пишется и там,
// где фонарика нет (headless, веб, desktop) — это намерение; светодиод трогаем, только если он есть.
// Гаснет всегда: `pause`, рассвет, новая ночь; ошибка `busy` / `failed` — тихо выключаемся до конца ночи.
import { clock } from "../core/clock"
import { TORCH } from "../core/controls"
import { bus, evt } from "../core/events"
import { nightTime } from "../core/state"

/** Подписка на шину. Подключает `src/boot.ts`. */
export const installTorch = (): void => {
  if (!TORCH.enabled) return evt("torch", "off-by-config")
  /** Светодиод есть и разрешён (до ответа `available()` — нет). */
  let hw = false
  /** Ошибка `busy` / `failed` в эту ночь — до конца ночи не трогаем. */
  let dead = false
  let lit = false
  let offAt = 0
  let lastAt = -Infinity

  if (!Torch.supported) evt("torch", "unsupported")
  else
    void Torch.available().then((yes) => {
      hw = yes
      evt("torch", yes ? "available" : "unsupported")
    })

  const drive = (on: boolean, level?: number): void => {
    if (!hw || dead) return
    Torch.set(on, level).catch((e: unknown) => {
      const code = e instanceof Error ? e.message : String(e)
      if (code === "unavailable") return // iOS: светодиод перегрелся — следующая вспышка попробует снова
      dead = true
      evt("torch", "failed", code)
      Torch.set(false).catch(() => {})
    })
  }

  const off = (why: string): void => {
    if (!lit) return
    lit = false
    evt("torch", "off", why)
    drive(false)
  }

  const flash = (why: string, sec: number, level: number): void => {
    const now = clock.now
    if (now - lastAt < TORCH.minGap) return
    lastAt = now
    lit = true
    offAt = now + sec
    evt("torch", "on", why, Math.round(level * 100) / 100)
    drive(true, level)
  }

  // погасить по кадрам ночи
  effect(() => {
    void nightTime.value
    if (lit && clock.now >= offAt) off("done")
  })

  bus.on("reply", () => flash("reply", TORCH.replyMs / 1000, 1))
  bus.on("lightning", (power) => {
    const p = Math.max(0, Math.min(1, power))
    const ms = TORCH.lightningMinMs + p * (TORCH.lightningMaxMs - TORCH.lightningMinMs)
    flash("lightning", ms / 1000, Math.max(TORCH.lightningLevel, p))
  })
  bus.on("night", () => {
    off("night")
    dead = false
    lastAt = -Infinity
  })
  bus.on("pause", () => {
    off("pause")
    if (hw) Torch.set(false).catch(() => {}) // на всякий случай: в фоне фонарик не горит никогда
  })
  bus.on("dawn", () => off("dawn"))
}
