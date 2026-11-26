// 3D-сцена: небо, туман, солнце, тон-маппинг — из профиля биома (`biome.ts`).
// Земля, море и растительность — куски тропы (`trail.ts`), герой — `hero.ts`, камера — `camera.ts`.
// Профили качества «лежит» / «смотрит» — позже (#23).
import { biomeAt } from "./biome"

/** Дальность прорисовки, м: чуть дальше последнего куска впереди; туман прячет край раньше. */
export const VIEW_FAR = 260

/** Создаёт сцену с небом, туманом и солнцем. Сцену открывает boot. */
export const createWorld = (): Scene => {
  const b = biomeAt(0)
  const scene = new Scene({
    skybox: b.sky,
    fog: { ...b.fog, height: 0 },
    environmentIntensity: b.ambient,
    postProcessing: { toneMapping: "neutral", saturation: 1.12, contrast: 1.06 },
  })
  scene.camera.far = VIEW_FAR
  scene.add(
    Light.sun({
      direction: b.sun.direction,
      color: b.sun.color,
      intensity: b.sun.intensity,
      shadowsQuality: 1,
      shadowDistance: 40,
    }),
  )
  return scene
}
