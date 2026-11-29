// Точка входа трейлера (#103): тот же «Маяк» без подсказок игры (`VIDEO.quiet`, F7 — снять UI для пролётов)
// и с ленивой ночью: сценарий `trailer` (Digit8) — автопилот реагирует с запозданием и отвлекается, кораблей
// меньше, не все дошли. Только для кадров (`_raw/video/make-trailer.py`); публикуемая игра — `main.ts`.
import { boot } from "../src/boot"
import { VIDEO } from "../src/core/video"
import { SCRIPTS } from "../src/device/input"
import { RENDER } from "../src/scene/world"
import { TRAILER_AIM, TRAILER_SEED } from "./trailer-night"

// кадры ролика — 3D в полном разрешении: в игре 0,75 и динамическое (под нагрузкой съёмки — до 0,5), ролик мылил
Object.assign(RENDER, { scale: 1, dynamic: false })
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
  // рукоять в ролике (окно `g-crank`): в тумане после крушения корабля 3 лампа садится (~10,7 с без завода →
  // 0,24, луч тускнеет и «чихает»), круговой свайп за 0,8 с — завод полный
  cranks: [{ from: 2760, f: 3400, frames: 48 }],
})
// Digit9 — пролог экрана-объяснения: луч из фонарной комнаты плавно ведёт от горизонта слева к гавани
// (ворота — u 0,18, v −0,52). Это своя короткая ночь того же сида; Digit8 потом начинает ночь заново.
SCRIPTS.push({
  name: "sweep",
  seed: TRAILER_SEED,
  fps: 60,
  aim: [
    { f: 0, u: -0.75, v: 0.85 },
    { f: 90, u: -0.7, v: 0.8 },
    { f: 330, u: -0.25, v: 0.15 },
    { f: 560, u: 0.18, v: -0.5 },
    { f: 900, u: 0.2, v: -0.52 },
  ],
})
boot()
