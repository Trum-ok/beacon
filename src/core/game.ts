// Правила путешествия: StateMachine start → идёт ⇄ привал → финиш (лагерь) → start (рекап — позже).
// Режим следует за `holding` через guard'ы, поэтому неважно, кто источник (касание или датчики)
// и держали ли телефон в момент старта. Game тикает часы и раньше всех в кадре.
import { clock, setSpeed } from "./clock"
import { bus, evt, type Mode } from "./events"
import { writeSave } from "./save"
import { biome, distance, holding, mode, seed, sessionBiomes, sessionStart, task } from "./state"

/** Как часто сохранять позицию в пути, реальные секунды. Ещё — при привале, паузе приложения и
 *  «Закончить». Каждый кадр — нельзя: localStorage переписывается целиком. */
const SAVE_EVERY = 5
/** После «Закончить» герой ещё ~0.6 с останавливается — дописать, где он встал. */
const SAVE_EVERY_STOPPED = 0.5

type FlowCtx = Record<string, never>

const Flow = defineStates<FlowCtx>({
  initial: "start",
  states: {
    start: { on: { begin: "walk" } },              // онбординг → Game.begin()
    walk: { on: { finish: "finish" }, to: { camp: () => holding.value } },  // взял телефон
    camp: { on: { finish: "finish" }, to: { walk: () => !holding.value } }, // положил
    // «Закончить» → лагерь там, где он оказался, и запись в журнал; «Ещё путь» → онбординг.
    // Здесь «держит» уже ни на что не влияет.
    finish: { on: { again: "start" } },
    // recap: { … }  — свернул / экран погас (позже)
  },
})

export class Game extends System<"game"> {
  private fsm!: StateMachine<FlowCtx>
  private sinceSave = 0
  private savedD = -1

  onAttach(): void {
    this.savedD = distance.value
    this.fsm = new StateMachine(Flow, {})
    this.fsm.on("change", (to, from) => {
      mode.value = to as Mode
      evt("state", `${from}→${to}`)
      bus.emit("mode", to as Mode, from as Mode | "")
      if (to === "camp") this.save() // взял телефон — естественная точка сохранения
    })
    // Лучшее, что можно сделать при сворачивании: на iOS/Android запись отсюда доходит до диска
    // только при возврате, поэтому основное — периодическое сохранение ниже.
    app.addEventListener("pause", () => this.save())
  }

  /** Сохранить позицию на тропе (сид не меняется). Повтор той же позиции — без записи. */
  save(): void {
    this.sinceSave = 0
    const d = distance.value
    if (Math.abs(d - this.savedD) < 0.005) return
    this.savedD = d
    writeSave({ seed: seed.value, d })
  }

  /** Старт сессии из онбординга. `taskText` — «над чем работаю», может быть пустым. */
  begin(taskText = ""): void {
    task.value = taskText.trim()
    sessionStart.value = distance.value // сессия продолжается с места прошлого лагеря
    sessionBiomes.value = [biome.value]
    clock.reset()
    evt("begin", task.value ? "task" : "no-task", `d=${distance.value.toFixed(2)}`)
    this.fsm.send("begin")
  }

  /** «Закончить» → финиш: герой разбивает лагерь там, где оказался (`scene/hero.ts`), итог и
   *  журнал — `ui/finish.ts` и `ai/journal.ts`. Позиция сохраняется, ускорение — снова ×1. */
  finish(): void {
    if (!this.fsm.send("finish")) return // уже в лагере или ещё на онбординге
    setSpeed(1)
    this.save()
    evt("finish", `d=${distance.value.toFixed(2)}`)
  }

  /** «Ещё путь» → снова онбординг: режим start, ×1. Позиция на тропе остаётся и сохраняется —
   *  следующая сессия начнётся от этого лагеря. `holding` не трогаем: он зеркалит руки человека,
   *  а не сессию. */
  again(): void {
    if (this.fsm.state !== "start") this.fsm.go("start")
    task.value = ""
    this.save()
    clock.reset()
    setSpeed(1)
    evt("again")
  }

  update(dt: number): void {
    clock.tick(dt)
    this.fsm.step(dt)
    this.sinceSave += dt
    const stopped = this.fsm.state === "start" || this.fsm.state === "finish"
    if (this.sinceSave >= (stopped ? SAVE_EVERY_STOPPED : SAVE_EVERY)) this.save()
    if (!sessionBiomes.value.includes(biome.value) && this.fsm.state !== "start") {
      sessionBiomes.value = [...sessionBiomes.value, biome.value]
    }
  }
}
