// Точка входа трейлера (#103): тот же «Маяк» без подсказок игры (`VIDEO.quiet`, F7 — снять UI для пролётов)
// и с ленивой ночью: сценарий `trailer` (Digit8) — автопилот реагирует с запозданием и отвлекается, кораблей
// меньше, не все дошли. Только для кадров (`_raw/video/make-trailer.py`); публикуемая игра — `main.ts`.
import { boot } from "../src/boot"
import { VIDEO } from "../src/core/video"
import { SCRIPTS } from "../src/device/input"
import { TRAILER_AIM, TRAILER_SEED } from "./trailer-night"

VIDEO.quiet = true
VIDEO.dark = true
VIDEO.wreck = true
const video = SCRIPTS.find((s) => s.name === "video")
SCRIPTS.push({
  name: "trailer",
  seed: TRAILER_SEED,
  fps: 60,
  aim: TRAILER_AIM.map(([f, u, v]) => ({ f, u, v })),
  logAim: true,
  wipes: video?.wipes,
})
boot()
