// Единственное место, где собирается приложение: сцена, системы, слушатели, источник «держит».
// Новая система области — одна строка здесь; остальное — в файле области.
import { wireAi } from "./ai/thought"
import { wireAudio } from "./audio/director"
import { evt } from "./core/events"
import { Game } from "./core/game"
import { wireHaptics } from "./device/haptics"
import { installHoldingSource } from "./device/holding"
import { Look } from "./device/look"
import { Campfire } from "./scene/camp"
import { CameraRig } from "./scene/camera"
import { Hero } from "./scene/hero"
import { Trail } from "./scene/trail"
import { createWorld } from "./scene/world"
import { mountCampActions } from "./ui/camp"
import { mountHud } from "./ui/hud"
import { showOnboarding } from "./ui/onboarding"
import { mountThought } from "./ui/thought"

export const boot = (): void => {
  const scene = createWorld()
    .system(Game) // правила и часы — первыми в кадре
    .system(Trail)
    .system(Hero) // after Game
    .system(Campfire) // зажигает и гасит Hero
    .system(Look) // осмотр на привале: наклон / свайп → `look`
    .system(CameraRig) // after Hero

  // слушатели — после того, как есть то, что они слушают
  wireAudio(scene)
  wireAi()
  wireHaptics()

  const start = (taskText: string): void => scene.game.begin(taskText)
  // «Закончить»: сброс сессии и снова онбординг (лагерь и журнал — позже)
  mountHud(scene, () => {
    scene.game.reset()
    showOnboarding(scene, start)
  })
  mountThought(scene)
  mountCampActions(scene) // «Ветку в костёр»
  installHoldingSource(scene)
  scene.open()
  evt("boot")

  showOnboarding(scene, start)
}
