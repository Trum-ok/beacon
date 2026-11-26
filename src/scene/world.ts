// 3D-сцена: небо, туман, солнце, тон-маппинг — из профиля биома (`biome.ts`).
// Земля, море и растительность — куски тропы (`trail.ts`), герой — `hero.ts`, камера — `camera.ts`.
// System `Sky` ведёт атмосферу за героем: на стыке биомов небо, туман, окружение и солнце плавно
// смешиваются по весу; пишет signal `biome`, когда меняется доминирующий (`[evt] biome <id> d=<км>`).
// Вечер (#31): в лагере (`mode` = finish) поверх биома за несколько секунд наплывает закат — солнце
// ниже, теплее и тусклее, небо и туман в закатных тонах, окружение тише; костёр (`camp.ts`, по
// `dusk.w`) становится главным светом кадра. «Ещё путь» — так же плавно обратно к дню.
// Лог `[evt] dusk on|off` — на смене цели.
// Профили качества «лежит» / «смотрит» — позже (#23).
import { evt } from "../core/events"
import { biome, distance, mode, seed } from "../core/state"
import { type Atmosphere, atmosphereOf, blendAt, mixColor } from "./biome"
import { lerp } from "./noise"
import { progressAt } from "./path"

/** Дальность прорисовки, м: чуть дальше последнего куска впереди; туман прячет край раньше. */
export const VIEW_FAR = 260

/** Шагов веса на стык: атмосфера меняется ступеньками по 1/STEPS (смена тумана и неба — не каждый кадр). */
const STEPS = 64

let sun: Light | null = null

/** Вечер в лагере: куда тянется атмосфера любого биома при весе 1. */
const DUSK: Omit<Atmosphere, "name"> = {
  sky: "#e06c78",
  fog: { color: "#ff8c74", density: 0.018, start: 12, heightFalloff: 0.07 },
  ambient: 8500,
  sun: { color: "#ff8c4c", intensity: 30000, direction: [-0.5, -0.32, -0.8] },
}
/** Секунд на переход день → вечер и обратно (реальных). */
const DUSK_TIME = 5
/** Ступеней веса вечера: атмосфера меняется только на смене ступени. */
const DUSK_STEPS = 48

/** Вес вечера 0…1 (сглаженный) — читает костёр, чтобы стать главным светом. */
export const dusk = { w: 0 }

const overlayDusk = (atm: Atmosphere, w: number): Atmosphere => {
  if (w <= 0) return atm
  const d = DUSK
  const a = atm.sun.direction, b = d.sun.direction
  const dir: [number, number, number] = [lerp(a[0], b[0], w), lerp(a[1], b[1], w), lerp(a[2], b[2], w)]
  const n = Math.hypot(dir[0], dir[1], dir[2]) || 1
  return {
    name: atm.name,
    sky: mixColor(atm.sky, d.sky, w),
    fog: {
      color: mixColor(atm.fog.color, d.fog.color, w),
      density: lerp(atm.fog.density, d.fog.density, w),
      start: lerp(atm.fog.start, d.fog.start, w),
      heightFalloff: lerp(atm.fog.heightFalloff, d.fog.heightFalloff, w),
    },
    ambient: lerp(atm.ambient, d.ambient, w),
    sun: {
      color: mixColor(atm.sun.color, d.sun.color, w),
      intensity: lerp(atm.sun.intensity, d.sun.intensity, w),
      direction: [dir[0] / n, dir[1] / n, dir[2] / n],
    },
  }
}

const atmosphereAt = (d: number, w = 0): { atm: Atmosphere; key: string } => {
  const bl = blendAt(seed.value, progressAt(d))
  const q = Math.round(bl.t * STEPS) / STEPS
  const qw = Math.round(w * DUSK_STEPS) / DUSK_STEPS
  return { atm: overlayDusk(atmosphereOf({ ...bl, t: q }), qw), key: `${bl.a.name}/${bl.b.name}/${q}/${qw}` }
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

  /** Линейный ход вечера 0…1; `dusk.w` — он же сглаженный. */
  private eve = 0
  private eveOn = false

  onAttach(): void { this.apply() }

  update(dt: number): void {
    const on = mode.value === "finish"
    if (on !== this.eveOn) {
      this.eveOn = on
      evt("dusk", on ? "on" : "off")
    }
    const step = Math.min(dt, 0.25) / DUSK_TIME
    this.eve = Math.max(0, Math.min(1, this.eve + (on ? step : -step)))
    const e = this.eve
    dusk.w = e * e * (3 - 2 * e)
    this.apply()
  }

  /** Вечером кадр собирается к огню: тёплая виньетка по краям и лёгкое свечение огня (bloom). */
  private eveLook(scene: Scene): void {
    const w = Math.round(dusk.w * DUSK_STEPS) / DUSK_STEPS
    if (w === this.lookW) return
    this.lookW = w
    const pp = scene.postProcessing
    if (w <= 0) {
      pp.vignette = false
      pp.bloom = false
      return
    }
    pp.vignette = { midPoint: lerp(0.9, 0.42, w), feather: 0.7, roundness: 0.3, color: "#2a1006" }
    pp.bloom = { intensity: 0.22 * w, levels: 6 }
  }

  private lookW = 0

  private apply(): void {
    const { atm, key } = atmosphereAt(distance.value, dusk.w)
    if (key !== this.key) {
      this.key = key
      const scene = this.scene
      scene.skybox = atm.sky
      scene.setFog({ ...atm.fog, height: 0 })
      scene.environmentIntensity = atm.ambient
      if (sun) { sun.color = atm.sun.color; sun.intensity = atm.sun.intensity; sun.direction = atm.sun.direction }
      this.eveLook(scene)
    }
    if (atm.name !== biome.value || !this.logged) {
      biome.value = atm.name
      this.logged = true
      evt("biome", atm.name, `d=${(distance.value / 1000).toFixed(2)}`)
    }
  }

  private logged = false
}
