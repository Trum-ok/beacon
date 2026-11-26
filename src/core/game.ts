// Правила путешествия: StateMachine start → идёт ⇄ привал (рекап и финиш — позже).
// Режим следует за `holding` через guard'ы, поэтому неважно, кто источник (касание или датчики)
// и держали ли телефон в момент старта. Game тикает часы и раньше всех в кадре.
import { clock, setSpeed } from "./clock"
import { bus, evt, type Mode } from "./events"
import { writeSave } from "./save"
import { distance, holding, mode, seed, sessionStart, task } from "./state"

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
    walk: { to: { camp: () => holding.value } },   // взял телефон
    camp: { to: { walk: () => !holding.value } },  // положил
    // recap: { … }  — свернул / экран погас (позже)
    // finish: { … } — «закончить» → лагерь и журнал (позже)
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
    clock.reset()
    evt("begin", task.value ? "task" : "no-task", `d=${distance.value.toFixed(2)}`)
    this.fsm.send("begin")
  }

  /** «Закончить» → снова онбординг: режим start, ×1. Позиция на тропе остаётся и сохраняется —
   *  следующая сессия начнётся отсюда. Лагерь и журнал — позже.
   *  `holding` не трогаем: он зеркалит руки человека, а не сессию. */
  reset(): void {
    if (this.fsm.state !== "start") this.fsm.go("start")
    task.value = ""
    this.save()
    clock.reset()
    setSpeed(1)
    evt("reset")
  }

  update(dt: number): void {
    clock.tick(dt)
    this.fsm.step(dt)
    this.sinceSave += dt
    if (this.sinceSave >= (this.fsm.state === "start" ? SAVE_EVERY_STOPPED : SAVE_EVERY)) this.save()
  }
}
