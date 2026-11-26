// 3D-сцена: небо, туман, солнце, тон-маппинг — из профиля биома (`biome.ts`).
// Земля, море и растительность — куски тропы (`trail.ts`), герой — `hero.ts`, камера — `camera.ts`.
// System `Sky` ведёт атмосферу за героем: на стыке биомов небо, туман, окружение и солнце плавно
// смешиваются по весу; пишет signal `biome`, когда меняется доминирующий (`[evt] biome <id> d=<км>`).
// Профили качества «лежит» / «смотрит» — позже (#23).
import { evt } from "../core/events"
import { biome, distance, seed } from "../core/state"
import { type Atmosphere, atmosphereOf, blendAt } from "./biome"
import { progressAt } from "./path"

/** Дальность прорисовки, м: чуть дальше последнего куска впереди; туман прячет край раньше. */
export const VIEW_FAR = 260

/** Шагов веса на стык: атмосфера меняется ступеньками по 1/STEPS (смена тумана и неба — не каждый кадр). */
const STEPS = 64

let sun: Light | null = null

const atmosphereAt = (d: number): { atm: Atmosphere; key: string } => {
  const bl = blendAt(seed.value, progressAt(d))
  const q = Math.round(bl.t * STEPS) / STEPS
  return { atm: atmosphereOf({ ...bl, t: q }), key: `${bl.a.name}/${bl.b.name}/${q}` }
}

/** Создаёт сцену с небом, туманом и солнцем — уже под биом того места, где стоит герой. Сцену открывает boot. */
export const createWorld = (): Scene => {
  const { atm } = atmosphereAt(distance.value)
  const scene = new Scene({
    skybox: atm.sky,
    fog: { ...atm.fog, height: 0 },
    environmentIntensity: atm.ambient,
    postProcessing: { toneMapping: "neutral", saturation: 1.12, contrast: 1.06 },
  })
  scene.camera.far = VIEW_FAR
  sun = Light.sun({
    direction: atm.sun.direction,
    color: atm.sun.color,
    intensity: atm.sun.intensity,
    shadowsQuality: 1,
    shadowDistance: 40,
  })
  scene.add(sun)
  return scene
}

/** Атмосфера за героем и signal `biome`. Ставится в boot после `Hero` (он двигает `distance`). */
export class Sky extends System<"sky"> {
  private key = ""

  onAttach(): void { this.apply() }

  update(): void { this.apply() }

  private apply(): void {
    const { atm, key } = atmosphereAt(distance.value)
    if (key !== this.key) {
      this.key = key
      const scene = this.scene
      scene.skybox = atm.sky
      scene.setFog({ ...atm.fog, height: 0 })
      scene.environmentIntensity = atm.ambient
      if (sun) { sun.color = atm.sun.color; sun.intensity = atm.sun.intensity }
    }
    if (atm.name !== biome.value || !this.logged) {
      biome.value = atm.name
      this.logged = true
      evt("biome", atm.name, `d=${(distance.value / 1000).toFixed(2)}`)
    }
  }

  private logged = false
}
