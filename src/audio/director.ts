// Кто что играет: слушает события игры и зовёт `sound`. Игра звук не вызывает — только это место.
// Заглушка; эмбиенты биомов, костёр, шаги — #21.
import { bus } from "../core/events"
import { sound } from "./sound"

export const wireAudio = (): void => {
  bus.on("mode", (to) => {
    if (to === "walk") sound.loop("ambient")
  })
}
