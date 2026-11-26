// Кто что играет: слушает события игры и зовёт `sound`. Игра звук не вызывает — только это место.
//
// идёт   — эмбиент биома в полную громкость;
// привал — эмбиент тише, поверх треск костра;
// с привала дальше — костёр затухает, эмбиент возвращается;
// лагерь (финиш) — как привал; «Ещё путь» — костёр затихает.
// ветка в огне (`bus "flare"`) — разовый треск.
// Смена биома (когда тропа начнёт слать событие) — `sound.loop("ambient-<биом>", { fade })`:
// эмбиенты в одной группе, прежний уйдёт кроссфейдом сам.
import { bus } from "../core/events"
import { installSound, sound } from "./sound"

/** Эмбиент текущего биома. Пока биом один — пляж. */
const AMBIENT = "ambient-beach"
const CAMP_AMBIENT_VOLUME = 0.45

export const wireAudio = (scene: Scene): void => {
  installSound(scene)

  bus.on("mode", (to, from) => {
    // «Начать» в онбординге — это касание: звук можно запускать (веб — из того же жеста)
    if (from === "start") sound.unlock()

    if (to === "walk") {
      sound.loop(AMBIENT, { fade: 2.5 })
      sound.volume(AMBIENT, 1, { fade: 2 })
      sound.stop("campfire", { fade: 2.5 })
    } else if (to === "camp" || to === "finish") {
      sound.loop("campfire", { fade: 1.5 })
      sound.volume(AMBIENT, CAMP_AMBIENT_VOLUME, { fade: 1.5 })
    } else if (to === "start" && from !== "") {
      sound.stop("campfire", { fade: 1.5 }) // «Ещё путь»: лагерь свёрнут, под онбордингом — эмбиент
    }
  })

  // взял / положил касанием — тоже жест (с датчиками это ничего не меняет: unlock идемпотентен)
  bus.on("hold", () => sound.unlock())

  // ветка упала в огонь — треск поверх костра
  bus.on("flare", () => sound.once("crackle"))
}
