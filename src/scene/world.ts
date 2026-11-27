// 3D-сцена: ночной залив из фонарной комнаты. «Сказочно-синяя» ночь: небо-купол — тёмный верх,
// светлый горизонт; луна с ореолом, лунный свет, туман по высоте, постобработка (ACES, bloom,
// виньетка, баланс белого). Цвета неба, воды, тумана и света — по этапу (`ATMOS`): их плавно ведёт
// `weather.ts` (`paintSky`, `fogOptions`, `grade`). Камера неподвижна в фонарной комнате (`LAMP`), за
// рамой и стеклом. Луч и пятно — `beam.ts`; вода с волной, дождь и вспышка молнии — `weather.ts`.
import { LAMP } from "../core/controls"
import { evt, type Stage } from "../core/events"
import { viewport } from "../core/state"

/** Параметры тумана (тип `FogOptions` SDK не глобальный). */
type Fog = Exclude<Parameters<Scene["setFog"]>[0], false>

type Rgb = [number, number, number]

/** Атмосфера этапа: небо (зенит, горизонт), вода, оттенок тумана (sRGB 0…255), лунный свет и
 *  окружение (лк), цвет луны, баланс белого (−1 холодно … 1 тепло) и экспозиция (ступени). */
export type Atmos = {
  zenith: Rgb
  horizon: Rgb
  water: Rgb
  fog: Rgb
  moonLux: number
  env: number
  moon: Rgb
  temperature: number
  exposure: number
  /** Сколько видно луну и её ореол, 0…1: в тучах шторма она почти пропадает. */
  moonShow: number
}

/** Палитра этапов: тихо — сказочно-синяя; туман — белёсый горизонт; дождь — глуше; шторм — заметно
 *  темнее; рассвет — светлый и тёплый. Переход между ними — `weather.ts` (`ATMOS_EASE`). */
export const ATMOS: Record<Stage, Atmos> = {
  calm: {
    zenith: [14, 24, 66], horizon: [112, 142, 204], water: [30, 66, 118], fog: [86, 116, 182],
    moonLux: 12000, env: 9000, moon: [184, 205, 242], temperature: -0.15, exposure: 0, moonShow: 1,
  },
  fog: {
    zenith: [30, 44, 88], horizon: [104, 128, 184], water: [24, 44, 82], fog: [70, 96, 156],
    moonLux: 7000, env: 11000, moon: [190, 204, 230], temperature: -0.08, exposure: 0, moonShow: 0.35,
  },
  rain: {
    zenith: [16, 24, 54], horizon: [84, 104, 152], water: [24, 50, 90], fog: [64, 84, 138],
    moonLux: 6000, env: 7000, moon: [170, 190, 230], temperature: -0.18, exposure: -0.1, moonShow: 0.3,
  },
  storm: {
    zenith: [6, 10, 28], horizon: [54, 68, 104], water: [14, 32, 64], fog: [44, 58, 100],
    moonLux: 3500, env: 4200, moon: [160, 180, 220], temperature: -0.22, exposure: -0.3, moonShow: 0.12,
  },
  dawn: {
    zenith: [74, 98, 168], horizon: [255, 192, 148], water: [72, 104, 156], fog: [240, 196, 180],
    moonLux: 26000, env: 16000, moon: [255, 214, 176], temperature: 0.3, exposure: 0.15, moonShow: 0.35,
  },
}

/** Цвет воды при создании сетки (дальше его ведёт атмосфера этапа, `weather.ts`). */
export const WATER_COLOR = "#21477a"

const FRAME = { frame: "#2c3650", brass: "#b08a4e", glass: "#a8c8ff10", moonDisc: "#f6f1dc" }

/** Камера: в фонарной комнате, чуть выше и впереди фонаря; смотрит на залив, горизонт у верхнего края. */
export const CAMERA = {
  at: [LAMP.x, LAMP.y + 1.5, LAMP.z - 0.4] as [number, number, number],
  lookAt: [LAMP.x, 0, LAMP.z - 37] as [number, number, number],
  fov: 62,
}

/** Туман: плотность при `weather.fog` = 0 и = 1, и как сильно молния (`flash` = 1) его прореживает.
 *  `cutoff` — дальше тумана нет: купол неба (`SKY.radius`) остаётся своим цветом, вода (до `−950`) в тумане. */
const FOG = { min: 0.004, max: 0.065, start: [6, 22], flashThin: 0.85, heightFalloff: 0.1, cutoff: 980, flashColor: [214, 226, 255] }

/** Купол неба: радиус, м (дальше воды и тумана), и ряды градиента; градиент — по углу над горизонтом:
 *  горизонт → зенит к `fadeDeg` (камера видит небо примерно до +8°). */
const SKY = { radius: 1200, rows: 256, fadeDeg: 16, glowDeg: 2.5 }

const skyPx = new Uint8Array(SKY.rows * 4)
let skyTex: Texture | null = null

/** Перекрашивает купол: тёмный зенит, светлый горизонт и чуть светлее полоска у самого горизонта. */
export const paintSky = (zenith: readonly number[], horizon: readonly number[]): void => {
  for (let j = 0; j < SKY.rows; j++) {
    // на desktop v = 0 — последний ряд данных; у сферы v растёт к верхнему полюсу
    const v = 1 - (j + 0.5) / SKY.rows // 1 — верх, 0 — низ
    const elev = (v - 0.5) * 180 // угол над горизонтом, °
    const t = Math.max(0, Math.min(1, elev / SKY.fadeDeg))
    const k = t * t * (3 - 2 * t)
    const glow = elev > -1 ? Math.exp(-Math.max(0, elev) / SKY.glowDeg) * 0.12 : 0
    for (let c = 0; c < 3; c++) {
      const base = horizon[c] + (zenith[c] - horizon[c]) * Math.pow(k, 0.7)
      skyPx[j * 4 + c] = Math.max(0, Math.min(255, Math.round(base + (255 - base) * glow)))
    }
    skyPx[j * 4 + 3] = 255
  }
  if (skyTex) skyTex.update(0, 0, 1, SKY.rows, skyPx)
}

let moonDisc: Mesh | null = null
let moonGlow: Mesh | null = null

/** Луна по этапу: `show` 0…1 — диск тонет в цвете горизонта, ореол гаснет. */
export const paintMoon = (show: number, horizon: readonly number[]): void => {
  if (!moonDisc || !moonGlow) return
  const k = Math.max(0, Math.min(1, show))
  const disc = [0xf6, 0xf1, 0xdc]
  moonDisc.material.color = hex(disc.map((c, i) => horizon[i] + (c - horizon[i]) * (0.25 + 0.75 * k)))
  moonGlow.material.color = "#ffffff" + Math.round(255 * k).toString(16).padStart(2, "0")
  moonGlow.visible = k > 0.02
}

/** Ореол луны: радиальный градиент, яркое ядро гаснет к краю. */
const glowTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = 220
      px[k + 1] = 232
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2.4) * 0.75)
    }
  return Texture.fromPixels(N, N, px)
}

/** Где луна: над горизонтом, чуть левее центра кадра; дальше `FOG.cutoff` — туман её не гасит. */
const MOON_AT: Rgb = [-400, 128, -1020]

/** Постобработка ночи: ACES, мягкий bloom (луч, огни, луна), виньетка в тёмно-синий, холодный баланс.
 *  Баланс белого и экспозицию по этапу меняет `grade` (каждая перемена — перепечка LUT, поэтому ступеньками). */
const POST = {
  bloom: { intensity: 0.28, levels: 6, threshold: true },
  vignette: { midPoint: 0.55, roundness: 0.3, feather: 0.65, color: "#050a1c" },
}

/** Цветокоррекция этапа: `temperature` −1…1, `exposure` в ступенях. Звать только при заметной перемене. */
export const grade = (scene: Scene, temperature: number, exposure: number): void => {
  scene.postProcessing.apply({ whiteBalance: { temperature, tint: 0 }, exposure })
}

/** Рама и стекло фонарной комнаты — узлы, чтобы проезд (`intro.ts`) прятал их снаружи. */
const lantern: Mesh[] = []

/** Показать или спрятать раму и стекло фонарной комнаты: снаружи (проезд) они висели бы в воздухе. */
export const showLantern = (v: boolean): void => {
  for (const m of lantern) if (m.visible !== v) m.visible = v
}

/** Рама и стекло фонарной комнаты: боковые стойки восьмигранника, латунный поручень внизу, лёгкое стекло. */
const lanternRoom = (scene: Scene): void => {
  const frame = Material.lit({ color: FRAME.frame, roughness: 0.8 })
  const brass = Material.lit({ color: FRAME.brass, roughness: 0.4, metallic: 1 })
  const R = 2.3
  lantern.length = 0
  for (const a of [-67.5, -45, 45, 67.5]) {
    const r = (a * Math.PI) / 180
    lantern.push(
      Mesh.box({
        name: "lantern-post",
        position: [LAMP.x + R * Math.sin(r), LAMP.y + 1.5, LAMP.z - R * Math.cos(r)],
        eulerAngles: [0, -a, 0],
        scale: [0.05, 4, 0.05],
        material: frame,
        castShadows: false,
      }),
    )
  }
  // латунный поручень — внизу кадра; стекло — едва заметное
  lantern.push(
    Mesh.box({ name: "lantern-rail", position: [LAMP.x, LAMP.y - 0.15, LAMP.z - R + 0.1], scale: [4, 0.07, 0.07], material: brass, castShadows: false }),
    Mesh.plane({
      name: "lantern-glass",
      normal: [0, 0, 1],
      position: [LAMP.x, LAMP.y + 0.5, LAMP.z - R],
      scale: [14, 6, 1],
      material: Material.unlit({ color: FRAME.glass, transparent: true }),
      castShadows: false,
    }),
  )
  scene.add(...lantern)
}

/** Создаёт ночную сцену: небо, луна, туман, постобработка, фонарная комната, камера. Открывает `src/boot.ts`. */
export const createWorld = (): Scene => {
  const a = ATMOS.calm
  const scene = new Scene({
    skybox: "#30508a",
    fog: fogOptions(0.2, 0, a.fog),
    environmentIntensity: a.env,
    postProcessing: {
      toneMapping: "aces",
      bloom: POST.bloom,
      vignette: POST.vignette,
      whiteBalance: { temperature: a.temperature, tint: 0 },
      exposure: a.exposure,
    },
  })

  // лунный свет — холодный и мягкий, сзади-сбоку: вода читается, но не пересвечена
  scene.add(Light.sun({ direction: [0.35, -0.45, -0.8], color: hex(a.moon), intensity: a.moonLux, shadowsQuality: 1, shadowDistance: 60 }))

  // небо — купол с градиентом (туман его не трогает: `cutoff`)
  paintSky(a.zenith, a.horizon)
  skyTex = Texture.fromPixels(1, SKY.rows, skyPx)
  scene.add(
    Mesh.sphere({
      name: "sky",
      radius: 1,
      scale: SKY.radius,
      position: [CAMERA.at[0], 0, CAMERA.at[2]],
      material: Material.unlit({ map: skyTex, doubleSided: true }),
      castShadows: false,
    }),
  )
  // луна — над горизонтом, чуть левее центра, с мягким ореолом (плоскость к камере)
  scene.add(
    (moonDisc = Mesh.sphere({
      name: "moon",
      radius: 1,
      scale: 24,
      position: MOON_AT,
      material: Material.unlit({ color: FRAME.moonDisc }),
      castShadows: false,
    })),
  )
  const glow = Mesh.plane({
    name: "moon-glow",
    normal: [0, 0, 1],
    material: Material.unlit({ color: "#ffffff", map: glowTexture(), transparent: true }),
    castShadows: false,
  })
  const [cx, cy, cz] = CAMERA.at
  const d = Math.hypot(MOON_AT[0] - cx, MOON_AT[1] - cy, MOON_AT[2] - cz)
  // чуть ближе луны, чтобы ореол лёг вокруг диска, а не перекрыл его
  const back = (d - 30) / d
  glow.position = [cx + (MOON_AT[0] - cx) * back, cy + (MOON_AT[1] - cy) * back, cz + (MOON_AT[2] - cz) * back]
  glow.lookAt([cx, cy, cz], "z")
  glow.scale = [260, 260, 1]
  scene.add(glow)
  moonGlow = glow

  // вода — сетка с волной до горизонта, её строит и двигает `weather.ts` (`waveAt`)

  lanternRoom(scene)

  // неподвижный план из фонарной комнаты
  scene.camera.position = CAMERA.at
  scene.camera.lookAt(CAMERA.lookAt)
  scene.camera.setProjection({ far: 2600 })
  setFov(scene.camera, CAMERA.fov)
  return scene
}

/** Кадр задуман под 844×390: на экране уже (4:3, портрет) держим тот же горизонтальный обзор —
 *  залив целиком, — поднимая вертикальный fov, но не выше `FRAMING.maxFov` (дальше — рыбий глаз).
 *  Шире задуманного — fov как есть (больше неба и воды по краям). */
const FRAMING = { aspect: 844 / 390, maxFov: 100 }

let wantFov = CAMERA.fov

/** Вертикальный fov под текущий аспект экрана для fov, задуманного под 844×390. */
export const fitFov = (fov: number, w: number, h: number): number => {
  if (w <= 0 || h <= 0) return fov
  const a = w / h
  if (a >= FRAMING.aspect) return fov
  const t = (Math.tan((fov * Math.PI) / 360) * FRAMING.aspect) / a
  return Math.min(FRAMING.maxFov, (Math.atan(t) * 360) / Math.PI)
}

/** Ставит fov камере с подгонкой под экран; `Framing` повторит при смене размера. Все места, где
 *  меняется fov сцены (план, проезд), идут через неё. */
export const setFov = (cam: Camera, fov: number): void => {
  wantFov = fov
  const [w, h] = cam.displaySize
  cam.fov = fitFov(fov, w, h)
}

/** Следит за размером экрана (поворот, окно предпросмотра): `viewport` для UI и fov под аспект. */
export class Framing extends System<"framing"> {
  update(): void {
    const [w, h] = this.scene.camera.displaySize
    const v = viewport.value
    if (w === v.w && h === v.h) return
    viewport.value = { w, h }
    setFov(this.scene.camera, wantFov)
    evt("viewport", `w=${Math.round(w)}`, `h=${Math.round(h)}`, `fov=${this.scene.camera.fov.toFixed(1)}`)
  }
}

/** sRGB 0…255 → `#rrggbb`. */
export const hex = (c: readonly number[]): string =>
  "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")

/** Параметры тумана: `fog` — плотность этапа (0…1), `flash` — вспышка молнии (0…1) его прореживает
 *  и высветляет, `tint` — оттенок этапа (`ATMOS[].fog`, sRGB 0…255). */
export const fogOptions = (fog: number, flash: number, tint: readonly number[] = ATMOS.calm.fog): Fog => {
  const f = Math.max(0, Math.min(1, fog))
  const fl = Math.max(0, Math.min(1, flash))
  // квадрат: тихо (0.2) — лёгкая дымка у горизонта, туман (0.7) — съедает дальний край
  const density = (FOG.min + (FOG.max - FOG.min) * f * f) * (1 - FOG.flashThin * fl)
  // на вспышке туман светлеет: залив тонет не в синем, а в белёсом свете
  const color = hex(tint.map((c, i) => c + (FOG.flashColor[i] - c) * fl))
  return {
    color,
    density,
    height: 0,
    heightFalloff: FOG.heightFalloff,
    start: FOG.start[0] + (FOG.start[1] - FOG.start[0]) * f,
    maxOpacity: 0.94,
    cutoff: FOG.cutoff,
  }
}
