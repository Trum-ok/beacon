// Единственное место, где собирается приложение: сцена, системы, слушатели.
// Новая система области — одна строка здесь; остальное — в файле области.
import { installSound } from "./audio/sound"
import { Clock } from "./core/clock"
import { evt } from "./core/events"
import { createWorld } from "./scene/world"

export const boot = (): void => {
  // Приложение горизонтальное: телефон держат боком. Desktop и headless вызов игнорируют —
  // там вьюпорт задают тесты и verify.sh (844×390).
  app.setOrientation("landscape")
  const scene = createWorld()
    .system(Clock) // игровые часы — первыми в кадре

  installSound(scene) // разблокировка звука первым касанием, тишина при сворачивании
  scene.open()
  evt("boot")
}
