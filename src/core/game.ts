// Правила путешествия: StateMachine start → идёт ⇄ привал (рекап и финиш — позже).
// Режим следует за `holding` через guard'ы, поэтому неважно, кто источник (касание или датчики)
// и держали ли телефон в момент старта. Game тикает часы и раньше всех в кадре.
import { clock } from "./clock"
import { bus, evt, type Mode } from "./events"
import { holding, mode, task } from "./state"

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

  onAttach(): void {
    this.fsm = new StateMachine(Flow, {})
    this.fsm.on("change", (to, from) => {
      mode.value = to as Mode
      evt("state", `${from}→${to}`)
      bus.emit("mode", to as Mode, from as Mode | "")
    })
  }

  /** Старт сессии из онбординга. `taskText` — «над чем работаю», может быть пустым. */
  begin(taskText = ""): void {
    task.value = taskText.trim()
    clock.reset()
    evt("begin", task.value ? "task" : "no-task")
    this.fsm.send("begin")
  }

  update(dt: number): void {
    clock.tick(dt)
    this.fsm.step(dt)
  }
}
