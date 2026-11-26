// Единственное место, где собирается приложение: сцена, системы, слушатели, источник «держит».
// Новая система области — одна строка здесь; остальное — в файле области.
import { wireJournal } from "./ai/journal"
import { wireAi } from "./ai/thought"
import { wireAudio } from "./audio/director"
import { evt } from "./core/events"
import { Game } from "./core/game"
import { installKeepAwake } from "./device/awake"
import { wireHaptics } from "./device/haptics"
import { installHoldingSource } from "./device/holding"
import { Look } from "./device/look"
import { Campfire } from "./scene/camp"
import { CameraRig } from "./scene/camera"
import { Hero } from "./scene/hero"
import { Trail } from "./scene/trail"
import { createWorld, Sky } from "./scene/world"
import { mountCampHint } from "./ui/camp"
import { mountFinish } from "./ui/finish"
import { mountHud } from "./ui/hud"
import { showOnboarding } from "./ui/onboarding"
import { mountThought } from "./ui/thought"

export const boot = (): void => {
  // Приложение горизонтальное: телефон лежит на столе боком. Desktop и headless вызов игнорируют —
  // там вьюпорт задают тесты и verify.sh (844×390). Ориентация не скачет → не скачет и `attitude`.
  app.setOrientation("landscape")
  const scene = createWorld()
    .system(Game) // правила и часы — первыми в кадре
    .system(Trail)
    .system(Hero) // after Game
    .system(Campfire) // зажигает и гасит Hero
    .system(Look) // осмотр на привале: наклон / свайп → `look`
    .system(CameraRig) // after Hero
    .system(Sky) // небо и туман биома — за героем

  // слушатели — после того, как есть то, что они слушают
  wireAudio(scene)
  wireAi()
  wireJournal()
  wireHaptics()

  const start = (taskText: string): void => scene.game.begin(taskText)
  // «Закончить» → лагерь и итог; «Ещё путь» → снова онбординг
  mountHud(scene, () => scene.game.finish())
  mountFinish(scene, () => {
    scene.game.again()
    showOnboarding(scene, start)
  })
  mountThought(scene)
  mountCampHint(scene) // «Коснись огня» — пока не бросил ни одной ветки
  installHoldingSource(scene)
  installKeepAwake(scene) // беззвучное видео держит экран всю сессию (эксперимент)
  scene.open()
  evt("boot")

  showOnboarding(scene, start)
}
