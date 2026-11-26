// Кто что играет: слушает события игры и зовёт `sound`. Игра звук не вызывает — только это место.
//
// идёт   — эмбиент биома в полную громкость;
// привал — эмбиент тише, поверх треск костра;
// с привала дальше — костёр затухает, эмбиент возвращается;
// лагерь (финиш) — как привал; «Ещё путь» — костёр затихает.
// ветка в огне (`bus "flare"`) — разовый треск.
// смена биома (signal `biome`) — `sound.loop("ambient-<биом>", { fade })`: эмбиенты в одной
// группе, прежний уйдёт кроссфейдом сам. Нет своего файла у биома — луг (ветер), не прибой.
import { bus } from "../core/events"
import { biome, mode } from "../core/state"
import { soundDef } from "./catalog"
import { installSound, sound } from "./sound"

const CAMP_AMBIENT_VOLUME = 0.45
/** Кроссфейд эмбиентов на стыке биомов, с: стык — сотни метров, спешить некуда. */
const BIOME_FADE = 6

/** Эмбиент биома из каталога; нет своего — луг (прибой вне пляжа ломает смену биома). */
const ambientOf = (id: string): string => (soundDef(`ambient-${id}`) ? `ambient-${id}` : "ambient-meadow")

export const wireAudio = (scene: Scene): void => {
  installSound(scene)
  let AMBIENT = ambientOf(biome.value)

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

  // новый биом — новый эмбиент (в онбординге ещё тишина: звук стартует с «Начать»)
  effect(() => {
    const next = ambientOf(biome.value)
    if (next === AMBIENT) return
    AMBIENT = next
    if (mode.peek() === "start") return
    const quiet = mode.peek() !== "walk"
    sound.loop(AMBIENT, { fade: BIOME_FADE, volume: quiet ? CAMP_AMBIENT_VOLUME : 1 })
  })

  // ветка упала в огонь — треск поверх костра
  bus.on("flare", () => sound.once("crackle"))
}
