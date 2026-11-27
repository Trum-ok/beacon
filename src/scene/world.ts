// 3D-сцена: ночной залив из фонарной комнаты. «Сказочно-синяя» ночь: небо-купол с градиентом от
// тёмно-синего зенита к светлому горизонту, луна, лунный свет, вода до горизонта, туман по высоте.
// Камера неподвижна в фонарной комнате (`LAMP`), за рамой и стеклом. Временная разметка акватории
// (`BAY`) — тонкие линии на воде, для отладки ввода. Луч и пятно — `beam.ts`; вода с волной, дождь и
// вспышка молнии — `weather.ts`.
// Всё — примитивы: модели, вода и постобработка придут задачей полировки.
import { BAY, LAMP } from "../core/controls"

/** Параметры тумана (тип `FogOptions` SDK не глобальный). */
type Fog = Exclude<Parameters<Scene["setFog"]>[0], false>

/** Палитра ночи. */
const NIGHT = {
  zenith: [24, 40, 86],
  horizon: [150, 178, 226],
  fog: "#7f9fd6",
  water: "#21477a",
  moon: "#b8cdf2",
  frame: "#3a4560",
  brass: "#b08a4e",
  glass: "#a8c8ff12",
  bounds: "#7fd2ff",
}

/** Цвет воды — сетку с волной строит `weather.ts`. */
export const WATER_COLOR = NIGHT.water

/** Базовый свет ночи: лунный свет, лк, и окружение (IBL), лк. Вспышка молнии (`weather.ts`) умножает их. */
export const NIGHT_LIGHT = { moonLux: 12000, env: 9000 }

/** Камера: в фонарной комнате, чуть выше и впереди фонаря; смотрит на залив, горизонт у верхнего края. */
export const CAMERA = {
  at: [LAMP.x, LAMP.y + 1.5, LAMP.z - 0.4] as [number, number, number],
  lookAt: [LAMP.x, 0, LAMP.z - 37] as [number, number, number],
  fov: 62,
}

/** Туман: плотность при `weather.fog` = 0 и = 1, и как сильно молния (`flash` = 1) его прореживает. */
const FOG = { min: 0.004, max: 0.045, flashThin: 0.85, heightFalloff: 0.12, cutoff: 320, flashColor: [214, 226, 255] }

/** Вертикальный градиент купола: ряд j — высота от зенита (верх) к горизонту и чуть ниже. */
const skyTexture = (): Texture => {
  const H = 64
  const px = new Uint8Array(H * 4)
  for (let j = 0; j < H; j++) {
    // на desktop v = 0 — последний ряд данных; у сферы v растёт к верхнему полюсу
    const v = 1 - (j + 0.5) / H // 1 — верх, 0 — низ
    const up = Math.max(0, Math.min(1, (v - 0.5) * 2)) // 0 на горизонте, 1 в зените
    const k = Math.pow(up, 0.45)
    for (let c = 0; c < 3; c++) px[j * 4 + c] = Math.round(NIGHT.horizon[c] + (NIGHT.zenith[c] - NIGHT.horizon[c]) * k)
    px[j * 4 + 3] = 255
  }
  return Texture.fromPixels(1, H, px)
}

/** Тонкая линия на воде от (x1, z1) до (x2, z2) — разметка акватории. */
const line = (x1: number, z1: number, x2: number, z2: number, mat: Material): Mesh => {
  const len = Math.hypot(x2 - x1, z2 - z1)
  const m = Mesh.box({
    name: "bay-bounds",
    position: [(x1 + x2) / 2, 0.04, (z1 + z2) / 2],
    scale: [Math.abs(x2 - x1) > 0 ? len : 0.25, 0.02, Math.abs(z2 - z1) > 0 ? len : 0.25],
    material: mat,
    castShadows: false,
  })
  return m
}

/** Рама и стекло фонарной комнаты: боковые стойки восьмигранника, латунный поручень внизу, лёгкое стекло. */
const lanternRoom = (scene: Scene): void => {
  const frame = Material.lit({ color: NIGHT.frame, roughness: 0.8 })
  const brass = Material.lit({ color: NIGHT.brass, roughness: 0.4, metallic: 1 })
  const R = 2.3
  for (const a of [-67.5, -45, 45, 67.5]) {
    const r = (a * Math.PI) / 180
    scene.add(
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
  scene.add(
    Mesh.box({ name: "lantern-rail", position: [LAMP.x, LAMP.y - 0.15, LAMP.z - R + 0.1], scale: [4, 0.07, 0.07], material: brass, castShadows: false }),
    Mesh.plane({
      name: "lantern-glass",
      normal: [0, 0, 1],
      position: [LAMP.x, LAMP.y + 0.5, LAMP.z - R],
      scale: [14, 6, 1],
      material: Material.unlit({ color: NIGHT.glass, transparent: true }),
      castShadows: false,
    }),
  )
}

/** Создаёт ночную сцену: небо, луна, вода, туман, фонарная комната, камера. Открывает `src/boot.ts`. */
export const createWorld = (): Scene => {
  const scene = new Scene({
    skybox: "#30508a",
    fog: fogOptions(0.2, 0),
    environmentIntensity: NIGHT_LIGHT.env,
    postProcessing: { toneMapping: "neutral", bloom: { intensity: 0.3, levels: 6 } },
  })

  // лунный свет — холодный и мягкий, сзади-сбоку: вода читается, но не пересвечена
  scene.add(Light.sun({ direction: [0.35, -0.45, -0.8], color: NIGHT.moon, intensity: NIGHT_LIGHT.moonLux, shadowsQuality: 1, shadowDistance: 60 }))

  // небо — купол с градиентом (туман его не трогает: `cutoff`)
  scene.add(
    Mesh.sphere({
      name: "sky",
      radius: 1,
      scale: 600,
      position: [CAMERA.at[0], 0, CAMERA.at[2]],
      material: Material.unlit({ map: skyTexture(), doubleSided: true }),
      castShadows: false,
    }),
  )
  // луна — над горизонтом, чуть левее центра
  scene.add(
    Mesh.sphere({
      name: "moon",
      radius: 1,
      scale: 9,
      position: [-150, 48, -380],
      material: Material.unlit({ color: "#f4f1e0" }),
      castShadows: false,
    }),
  )

  // вода — сетка с волной до горизонта, её строит и двигает `weather.ts` (`waveAt`)

  // временная разметка акватории — для отладки ввода
  const bounds = Material.unlit({ color: NIGHT.bounds + "60", transparent: true })
  scene.add(
    line(BAY.left, BAY.near, BAY.right, BAY.near, bounds),
    line(BAY.left, BAY.far, BAY.right, BAY.far, bounds),
    line(BAY.left, BAY.near, BAY.left, BAY.far, bounds),
    line(BAY.right, BAY.near, BAY.right, BAY.far, bounds),
  )

  lanternRoom(scene)

  // неподвижный план из фонарной комнаты
  scene.camera.position = CAMERA.at
  scene.camera.lookAt(CAMERA.lookAt)
  scene.camera.setProjection({ fov: CAMERA.fov, far: 1500 })
  return scene
}

/** Параметры тумана: `fog` — плотность этапа (0…1), `flash` — вспышка молнии (0…1) его прореживает. */
export const fogOptions = (fog: number, flash: number): Fog => {
  const f = Math.max(0, Math.min(1, fog))
  const density = (FOG.min + (FOG.max - FOG.min) * f) * (1 - FOG.flashThin * Math.max(0, Math.min(1, flash)))
  // на вспышке туман светлеет: залив тонет не в синем, а в белёсом свете
  const fl = Math.max(0, Math.min(1, flash))
  const base = [0x7f, 0x9f, 0xd6]
  const color = fl > 0 ? "#" + base.map((c, i) => Math.round(c + (FOG.flashColor[i] - c) * fl).toString(16).padStart(2, "0")).join("") : NIGHT.fog
  return {
    color,
    density,
    height: 0,
    heightFalloff: FOG.heightFalloff,
    start: 6,
    maxOpacity: 0.92,
    cutoff: FOG.cutoff,
  }
}
