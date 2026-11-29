// 3D-сцена: ночной залив из фонарной комнаты. «Сказочно-синяя» ночь: небо-купол — тёмный верх,
// светлый горизонт; луна с ореолом, лунный свет, туман по высоте, постобработка (ACES, bloom,
// виньетка, баланс белого). Цвета неба, воды, тумана и света — по этапу (`ATMOS`): их плавно ведёт
// `weather.ts` (`paintSky`, `fogOptions`, `grade`). Камера неподвижна в фонарной комнате (`LAMP`), за
// рамой и стеклом. Луч и пятно — `beam.ts`; вода с волной, дождь и вспышка молнии — `weather.ts`.
import { LAMP } from "../core/controls"
import { evt, type Stage } from "../core/events"
import { viewport } from "../core/state"
import { VIDEO } from "../core/video"
import { coast } from "./coast"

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
  /** Видимый туман (`weather.ts`, `MIST`): цвет пелен и гряд (sRGB) и множитель их альфы к `fogVeil`.
   *  В дождь и шторм пелены тоньше и синее — кадр не молочно-серый, пятно луча светлее всего (#107). */
  mist: Rgb
  veil: number
}

/** Палитра этапов: тихо — сказочно-синяя; туман — белёсый горизонт; дождь — глуше, луна в тучах; шторм —
 *  заметно темнее, горизонт тонет; рассвет — светлый и тёплый. Переход между ними — `weather.ts` (`ATMOS_EASE`). */
export const ATMOS: Record<Stage, Atmos> = {
  calm: {
    zenith: [14, 24, 66], horizon: [112, 142, 204], water: [30, 66, 118], fog: [86, 116, 182],
    moonLux: 12000, env: 9000, moon: [184, 205, 242], temperature: -0.15, exposure: 0, moonShow: 1,
    mist: [121, 151, 212], veil: 1,
  },
  fog: {
    // #156: темнее тихого — туман не светлая плёнка на кадре, а синяя мгла, в которой горят луч и огни
    zenith: [22, 34, 74], horizon: [92, 116, 172], water: [22, 42, 80], fog: [58, 82, 142],
    moonLux: 6000, env: 7500, moon: [190, 204, 230], temperature: -0.1, exposure: 0, moonShow: 0.35,
    mist: [88, 112, 170], veil: 1,
  },
  rain: {
    zenith: [16, 24, 54], horizon: [84, 104, 152], water: [24, 50, 90], fog: [52, 76, 138],
    moonLux: 6000, env: 7000, moon: [170, 190, 230], temperature: -0.18, exposure: -0.1, moonShow: 0,
    mist: [62, 90, 156], veil: 0.4,
  },
  // #137: шторм темнее тихого, но синий, а не серо-бурый — вода и дымка насыщенно-синие, экспозиция
  // мягче: огни и пена кораблей читаются, вспышка молнии — на синем
  storm: {
    zenith: [8, 14, 40], horizon: [42, 58, 104], water: [16, 42, 96], fog: [26, 46, 104],
    moonLux: 3600, env: 4600, moon: [160, 180, 220], temperature: -0.25, exposure: -0.2, moonShow: 0,
    mist: [34, 58, 124], veil: 0.15,
  },
  // #173: на рассвете солнце сильнее, окружение слабее (было 26000 / 16000) — тени пролёта читаются
  dawn: {
    zenith: [74, 98, 168], horizon: [255, 192, 148], water: [72, 104, 156], fog: [240, 196, 180],
    moonLux: 50000, env: 12000, moon: [255, 214, 176], temperature: 0.3, exposure: 0.15, moonShow: 0.35,
    mist: [241, 193, 165], veil: 1,
  },
}

/** Только ролик (`VIDEO.dark`, #103): «тихо» заметно темнее — залив без луча тёмный, маяк нужен; огни
 *  кораблей, окна деревни и луч (HDR, bloom) читаются. Всё ещё сказочно-синяя ночь, не чёрная. Подменяет
 *  `ATMOS.calm` в `createWorld` — до того, как его прочтут погода, берег, деревня и облака. */
const CALM_DARK: Atmos = {
  zenith: [5, 10, 34], horizon: [52, 72, 124], water: [12, 30, 66], fog: [34, 52, 98],
  moonLux: 3800, env: 3600, moon: [150, 176, 228], temperature: -0.25, exposure: -0.3, moonShow: 0.8,
  mist: [64, 86, 146], veil: 1,
}

/** Цвет воды при создании сетки (дальше его ведёт атмосфера этапа, `weather.ts`). */
export const WATER_COLOR = "#21477a"

const FRAME = { moonDisc: "#f6f1dc" }

/** Камера: в фонарной комнате, чуть выше и впереди фонаря; смотрит на залив, горизонт у верхнего края. */
export const CAMERA = {
  at: [LAMP.x, LAMP.y + 1.5, LAMP.z - 0.4] as [number, number, number],
  lookAt: [LAMP.x, 0, LAMP.z - 43] as [number, number, number],
  fov: 52,
}

/** Туман: плотность при `weather.fog` = 0 и = 1, и как сильно молния (`flash` = 1) его прореживает.
 *  `cutoff` — дальше тумана нет: купол неба (`SKY.radius`) остаётся своим цветом, вода (до `−950`) в тумане. */
const FOG = {
  // #156: начало отодвинуто за гавань (берег, пирс и гавань чистые и цветные), к дальнему краю гуще
  min: 0.004, max: 0.085, start: [20, 38], flashThin: 0.97, heightFalloff: 0.1, cutoff: 980, flashColor: [150, 180, 245],
  /** Видимый туман (полосы над водой, свечение в луче): с `veilFrom` проступает, к `veilFull` — во всю
   *  силу; степень `veilPow` — на дождь (0,55) и шторм (0,5) он заметно реже, а в тихо (0,2) его нет.
   *  Пелены в дождь и шторм ещё и тоньше по `ATMOS[].veil`; свечение луча — по `fogVeil` как есть. */
  veilFrom: 0.25, veilFull: 0.7, veilPow: 1.6,
}

/** Сила видимого тумана 0…1 по `weather.fog`: полосы над водой (`weather.ts`) и свечение луча в тумане
 *  (`beam.ts`). Тихо — 0, туман — 1, дождь ~0,5, шторм ~0,4; `weather.fog` плавно идёт к этапу, поэтому и
 *  туман наплывает и редеет за секунды, без скачка. */
export const fogVeil = (fog: number): number => {
  const t = Math.max(0, Math.min(1, (fog - FOG.veilFrom) / (FOG.veilFull - FOG.veilFrom)))
  return Math.pow(t, FOG.veilPow)
}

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
  // в тучах дождя и шторма луны нет совсем — диск не просвечивает
  moonDisc.visible = k > 0.02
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
export const MOON_AT: Rgb = [-400, 128, -1020]

/** Разрешение 3D: доля экрана и динамическое ужатие под нагрузкой (рассвет его выключает — `finale.ts`). */
export const RENDER = { scale: 0.75, dynamic: true }

/** Куда светит луна (направление света). */
export const MOON_DIR: Rgb = [0.35, -0.45, -0.8]

/** Солнце сцены — одно (`Light.lastSun`): ночью луна без теней. Тени задаются только при создании, поэтому
 *  рассвет (`finale.ts`) меняет его на новое с тенями и обратно — `relight`; цвет и сила переходят к новому. */
export const relight = (scene: Scene, shadows: { quality: 1 | 2; distance: number } | null, direction: readonly number[] = MOON_DIR): Light => {
  const old = Light.lastSun
  const color = old ? old.color : hex(ATMOS.calm.moon)
  const intensity = old ? old.intensity : ATMOS.calm.moonLux
  const sun = Light.sun({
    direction: [direction[0], direction[1], direction[2]],
    color,
    intensity,
    ...(shadows ? { shadowsQuality: shadows.quality, shadowDistance: shadows.distance } : { shadowsQuality: 0 as const }),
  })
  scene.add(sun)
  if (old) {
    scene.remove(old)
    old.destroy()
  }
  return sun
}

/** Постобработка ночи: ACES, bloom с порогом — светятся только HDR-огни (фонари кораблей, окна и фонари
 *  деревни, огни гавани и берега, линза, ракета), синяя ночь ниже порога не замывается; лёгкий `lensFlare`
 *  — только на миг молнии и ракеты (`lensFlare(scene, who, on)`); `highlight` срезает
 *  вклад одного пикселя — мелкие огни не мерцают. «Грязная линза» — `dirt` (капли и разводы на стекле
 *  фонарной), её силу ведёт `lensDirt` от залитого стекла. Виньетка в тёмно-синий, холодный баланс.
 *  Баланс белого и экспозицию по этапу меняет `grade` (каждая перемена — перепечка LUT, поэтому ступеньками);
 *  bloom — «живая» полоса, без перепечки. */
const POST = {
  bloom: { intensity: 0.3, levels: 6, threshold: true, highlight: 60, lensFlare: false, dirtStrength: 0 },
  vignette: { midPoint: 0.55, roundness: 0.3, feather: 0.65, color: "#050a1c" },
}

/** Грязная линза: сила `dirt` на сухом и на залитом стекле (`glass` 0…1), прибавка `intensity` bloom на
 *  залитом, шаг — перемена не чаще 1/10, размер текстуры. */
const DIRT = { dry: 0.04, wet: 2.5, bloom: 0.1, step: 10, w: 256, h: 128 }

/** Текстура «грязной линзы» (множитель bloom): тусклый фон, мягкие разводы, капли кольцом с ярким бликом,
 *  потёки сверху вниз. Сид фиксирован — каждая ночь одна и та же. */
const dirtTexture = (): Texture => {
  const W = DIRT.w, H = DIRT.h
  const v = new Float32Array(W * H).fill(0.06)
  let s = 7331
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const add = (i: number, j: number, a: number): void => {
    if (i >= 0 && j >= 0 && i < W && j < H) v[j * W + i] += a
  }
  // разводы: крупные мягкие пятна
  for (let n = 0; n < 9; n++) {
    const cx = rnd() * W, cy = rnd() * H, r = 18 + rnd() * 40, a = 0.12 + rnd() * 0.22
    for (let j = Math.floor(cy - r); j <= cy + r; j++)
      for (let i = Math.floor(cx - r * 1.4); i <= cx + r * 1.4; i++) {
        const d = Math.hypot((i - cx) / 1.4, j - cy) / r
        if (d < 1) add(i, j, a * (1 - d * d) * (1 - d * d))
      }
  }
  // потёки: тонкие дорожки вниз с покачиванием, светлее к хвосту
  for (let n = 0; n < 14; n++) {
    const x = rnd() * W, top = rnd() * H * 0.6, len = 15 + rnd() * 50, ph = rnd() * 6.28
    for (let j = Math.floor(top); j < Math.min(H, top + len); j++) {
      const cx = x + 1.2 * Math.sin(j * 0.15 + ph)
      for (let i = Math.floor(cx - 2); i <= cx + 2; i++) {
        const d = Math.abs(i + 0.5 - cx)
        if (d < 1.4) add(i, j, 0.35 * (1 - d / 1.4) * (0.5 + 0.5 * (j - top) / len))
      }
    }
  }
  // капли: обод ярче середины, блик сверху-слева
  for (let n = 0; n < 160; n++) {
    const cx = rnd() * W, cy = rnd() * H, r = 0.8 + 4 * Math.pow(rnd(), 2.2), a = 0.4 + 0.6 * rnd()
    for (let j = Math.floor(cy - r - 1); j <= cy + r + 1; j++)
      for (let i = Math.floor(cx - r - 1); i <= cx + r + 1; i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / r
        if (d > 1.1) continue
        const rim = Math.exp(-Math.pow((d - 0.85) / 0.18, 2))
        const glint = Math.exp(-Math.pow(Math.hypot(i + 0.5 - (cx - 0.35 * r), j + 0.5 - (cy - 0.35 * r)) / Math.max(0.6, 0.3 * r), 2))
        add(i, j, a * (0.25 + 0.6 * rim + 0.8 * glint))
      }
  }
  const px = new Uint8Array(W * H * 4)
  for (let k = 0; k < W * H; k++) {
    const c = Math.round(255 * Math.min(1, v[k] * 2))
    px[k * 4] = Math.round(c * 0.9)
    px[k * 4 + 1] = Math.round(c * 0.95)
    px[k * 4 + 2] = c
    px[k * 4 + 3] = 255
  }
  return Texture.fromPixels(W, H, px)
}

/** Кто сейчас просит `lensFlare`: вспышка молнии (`glass.ts` по `flash`) и звезда ракеты (`flare.ts`). */
const flareWant = { flash: false, rocket: false }
let flareSent = false
/** Лёгкий `lensFlare` только на миг яркого источника — молния, ракета: всю ночь «призраки» пятна луча
 *  ложились бы столбом света через середину кадра. Живая полоса bloom — без перепечки LUT. */
export const lensFlare = (scene: Scene, who: keyof typeof flareWant, on: boolean): void => {
  flareWant[who] = on
  const v = flareWant.flash || flareWant.rocket
  if (v === flareSent) return
  flareSent = v
  scene.postProcessing.apply({ bloom: { lensFlare: v } })
}

let dirtKey = -1
/** Сила «грязной линзы» от залитого стекла (`glass` 0…1): в тихо почти не видно, в дождь и шторм bloom
 *  огней проявляет капли и разводы. Ступенями 1/10 — пишет в bloom только при перемене (живая полоса,
 *  LUT не печёт). Зовёт `glass.ts`. */
export const lensDirt = (scene: Scene, glass: number): void => {
  const q = Math.round(Math.max(0, Math.min(1, glass)) * DIRT.step)
  if (q === dirtKey) return
  dirtKey = q
  const k = q / DIRT.step
  // порог bloom не снимаем и на залитом стекле: без него bloom мылил весь кадр (шторм молочный, корабли
  // не читались); капли проступают вокруг HDR-огней — за счёт сильной `dirtStrength`, а не мути
  scene.postProcessing.apply({
    bloom: {
      dirtStrength: DIRT.dry + (DIRT.wet - DIRT.dry) * k,
      intensity: POST.bloom.intensity + DIRT.bloom * k,
    },
  })
}

/** Цветокоррекция этапа: `temperature` −1…1, `exposure` в ступенях. Звать только при заметной перемене. */
export const grade = (scene: Scene, temperature: number, exposure: number): void => {
  scene.postProcessing.apply({ whiteBalance: { temperature, tint: 0 }, exposure })
}

/** Рама, стекло и галерея фонарной комнаты — узлы, чтобы проезд (`intro.ts`) прятал их снаружи. */
const lantern: Node[] = []

/** Показать или спрятать фонарную комнату: снаружи (проезд) она висела бы в воздухе. */
export const showLantern = (v: boolean): void => {
  for (const m of lantern) if (m.visible !== v) m.visible = v
}

/** Фонарная комната вокруг `LAMP` — передний план кадра. Многогранник: широкое окно на залив
 *  (углы ±45°) и узкие боковые грани; углы `corners` — градусы от оси кадра (−z). Высоты — от `LAMP.y`.
 *  Всё ниже взгляда держится под ~41° вниз от камеры — гавань (z ≈ −19…−30) не закрыта: подоконник и
 *  латунный поручень — нижняя полоса кадра, за стеклом — поручень и балясины наружной галереи,
 *  стойки переплёта — по краям кадра. Горизонтальных перемычек нет: на высоте камеры она легла бы
 *  ровно на горизонт. Тёплый отсвет лампы — слабый `emissive` на латуни и раме. */
const ROOM = {
  corners: [-112.5, -90, -67.5, -45, 45, 67.5, 90, 112.5],
  /** радиус углов: стекло, галерея */
  glassR: 3.2,
  galleryR: 4.5,
  /** высоты относительно `LAMP.y`: подоконник, низ стены, латунный поручень внутри, верх стоек */
  sill: -0.5,
  wallLow: -2.2,
  rail: 0,
  railIn: 0.42,
  top: 5,
  /** галерея снаружи: палуба, поручень, средняя перекладина, шаг балясин */
  deck: -2.1,
  galleryTop: -0.82,
  galleryMid: -1.35,
  balusterStep: 0.34,
  /** линза лампы вокруг `LAMP`: радиус, высота, свечение (HDR — под bloom и `lensFlare`: ярче ~10) */
  lens: { r: 0.45, h: 0.9, glow: [14, 11, 6.5] as Rgb },
  colors: { frame: "#28304a", wall: "#161c2e", sill: "#2b3452", brass: "#c09452", glow: "#3a2710", frameGlow: "#0e0a08", iron: "#1a2036", lens: "#fff2d0", glass: "#d6e6ff" },
}

type P2 = [number, number]

/** Где чайка садится на поручень наружной галереи (широкое окно, грань между углами ±45°, слева — справа рукоять): точки
 *  поверх поручня и куда она смотрит (рыскание, °: 0 — к камере, 180 — на залив). Читает `gulls.ts`.
 *  `y` — центр тельца сидящей (верх поручня + полвысоты тельца при `GULLS.perchScale`). */
export const PERCH = {
  y: LAMP.y + ROOM.galleryTop + 0.04 + 0.06,
  spots: [
    { x: LAMP.x - 2.75, z: LAMP.z - ROOM.galleryR * Math.SQRT1_2, yaw: 115 },
    { x: LAMP.x - 1.9, z: LAMP.z - ROOM.galleryR * Math.SQRT1_2, yaw: -125 },
  ],
}

/** Глубина стекла окна от фонаря по горизонтали (широкое окно, углы ±45°): от него начинается луч (`beam.ts`). */
export const WINDOW_DEPTH = ROOM.glassR * Math.cos(Math.PI / 4)

/** Точка на окружности радиуса `r` под углом `deg` от оси кадра (−z), относительно `LAMP`. */
const around = (deg: number, r: number): P2 => {
  const a = (deg * Math.PI) / 180
  return [LAMP.x + r * Math.sin(a), LAMP.z - r * Math.cos(a)]
}

/** Брусья фонарной комнаты по материалам: каждый — одна `InstancedMesh` (единичный куб, растянутый
 *  трансформом экземпляра), а не меш на брус. */
type Bars = Map<Material, { name: string; at: { position: [number, number, number]; yaw: number; scale: [number, number, number] }[] }>

/** Брус с центром `position`, повёрнутый на `yaw`° вокруг вертикали, размеров `scale`. */
const bar = (bars: Bars, name: string, material: Material, position: [number, number, number], yaw: number, scale: [number, number, number]): void => {
  let set = bars.get(material)
  if (!set) bars.set(material, (set = { name, at: [] }))
  set.at.push({ position, yaw, scale })
}

/** Брус между двумя точками на высоте `y`: длина вдоль отрезка, `h` — высота, `d` — толщина. */
const beamBetween = (bars: Bars, name: string, p: P2, q: P2, y: number, h: number, d: number, material: Material): void => {
  const dx = q[0] - p[0]
  const dz = q[1] - p[1]
  bar(bars, name, material, [(p[0] + q[0]) / 2, y, (p[1] + q[1]) / 2], (Math.atan2(-dz, dx) * 180) / Math.PI, [Math.hypot(dx, dz), h, d])
}

/** Сплошные горизонтальные пояса (поручни, подоконник, стена) — одна сетка на материал: ломаная по углам
 *  комнаты с прямоугольным сечением и **усовым стыком** на каждом углу (#169). Отдельные брусья на углах
 *  налезали друг на друга торцами и оставляли клин снаружи — стык читался ступенькой. */
type Runs = Map<Material, { name: string; pos: number[]; nrm: number[]; ind: number[] }>

/** Пояс по ломаной `pts` (план, по порядку) на высоте `y` (центр сечения): `h` — высота, `d` — толщина. */
const run = (runs: Runs, name: string, material: Material, pts: P2[], y: number, h: number, d: number): void => {
  let set = runs.get(material)
  if (!set) runs.set(material, (set = { name, pos: [], nrm: [], ind: [] }))
  const s = set
  const N = pts.length
  // нормали отрезков в плане (наружу — влево от хода; знак неважен: стороны симметричны)
  const nx: number[] = [], nz: number[] = []
  for (let i = 0; i < N - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1]
    const l = Math.hypot(dx, dz) || 1
    nx.push(-dz / l)
    nz.push(dx / l)
  }
  // смещение на полтолщины в вершине: на углу — по биссектрисе, удлинённое на 1/cos полуугла (ус)
  const off = (k: number): P2 => {
    const a = Math.max(0, k - 1), b = Math.min(N - 2, k)
    let mx = nx[a] + nx[b], mz = nz[a] + nz[b]
    const ml = Math.hypot(mx, mz) || 1
    mx /= ml
    mz /= ml
    const c = mx * nx[b] + mz * nz[b] || 1
    return [(mx / c) * (d / 2), (mz / c) * (d / 2)]
  }
  const y0 = y - h / 2, y1 = y + h / 2
  const quad = (q: number[][], n: [number, number, number]): void => {
    const base = s.pos.length / 3
    for (const v of q) {
      s.pos.push(v[0], v[1], v[2])
      s.nrm.push(n[0], n[1], n[2])
    }
    // обход — против часовой, если смотреть со стороны нормали
    const ux = q[1][0] - q[0][0], uy = q[1][1] - q[0][1], uz = q[1][2] - q[0][2]
    const vx = q[2][0] - q[0][0], vy = q[2][1] - q[0][1], vz = q[2][2] - q[0][2]
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) s.ind.push(base, base + 1, base + 2, base, base + 2, base + 3)
    else s.ind.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }
  const L: P2[] = [], R: P2[] = []
  for (let k = 0; k < N; k++) {
    const o = off(k)
    L.push([pts[k][0] + o[0], pts[k][1] + o[1]])
    R.push([pts[k][0] - o[0], pts[k][1] - o[1]])
  }
  for (let i = 0; i < N - 1; i++) {
    const a = L[i], b = L[i + 1], c = R[i + 1], e = R[i]
    quad([[a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]], [e[0], y1, e[1]]], [0, 1, 0])
    quad([[a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y0, c[1]], [e[0], y0, e[1]]], [0, -1, 0])
    quad([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [nx[i], 0, nz[i]])
    quad([[e[0], y0, e[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [e[0], y1, e[1]]], [-nx[i], 0, -nz[i]])
  }
  // торцы на концах ломаной
  const cap = (k: number, sign: number): void => {
    const i = k === 0 ? 0 : N - 2
    const tx = nz[i] * sign, tz = -nx[i] * sign
    quad([[L[k][0], y0, L[k][1]], [R[k][0], y0, R[k][1]], [R[k][0], y1, R[k][1]], [L[k][0], y1, L[k][1]]], [tx, 0, tz])
  }
  cap(0, -1)
  cap(N - 1, 1)
}

/** Пояса — по одной `Mesh` на материал. */
const meshRuns = (runs: Runs): Mesh[] =>
  [...runs].map(([material, s]) =>
    Mesh.from(new Geometry(new Float32Array(s.pos), new Float32Array(s.nrm), new Uint16Array(s.ind), new Float32Array((s.pos.length / 3) * 2)), {
      name: s.name,
      material,
      castShadows: false,
      receiveShadows: false,
    }),
  )

/** Брусья — по одной `InstancedMesh` на материал (имя — первого бруса этого материала). */
const instanceBars = (bars: Bars): InstancedMesh[] =>
  [...bars].map(([material, set]) => {
    const im = new InstancedMesh(Geometry.box(1), set.at.length, { name: set.name, material, castShadows: false })
    set.at.forEach((b, i) => im.setAt(i, { position: b.position, rotation: Quat.fromEuler(0, b.yaw, 0), scale: b.scale }))
    return im.commit()
  })

/** Стекло: почти прозрачное, чуть плотнее к низу и к краям, с двумя мягкими косыми бликами. */
const glassTexture = (): Texture => {
  const W = 32, H = 64
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W
      const v = (j + 0.5) / H // 0 — низ (на desktop ряды снизу)
      const edge = Math.pow(Math.abs(u - 0.5) * 2, 6)
      const low = Math.pow(1 - v, 5)
      const s = u * 0.9 + v * 0.55
      const streak = Math.exp(-Math.pow((s - 0.62) / 0.035, 2)) + 0.6 * Math.exp(-Math.pow((s - 0.74) / 0.02, 2))
      const k = (j * W + i) * 4
      px[k] = 214
      px[k + 1] = 230
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.min(0.2, 0.025 + 0.07 * edge + 0.09 * low + 0.05 * streak))
    }
  return Texture.fromPixels(W, H, px)
}

/** Фонарная комната: стойки переплёта, стена с подоконником, латунный поручень на кронштейнах, стекло,
 *  наружная галерея с балясинами. Брусья — шесть `InstancedMesh` (по материалу), лампа — 4 меша, без теней. */
const lanternRoom = (scene: Scene): void => {
  const C = ROOM.colors
  const frame = Material.lit({ color: C.frame, roughness: 0.7, emissive: C.frameGlow })
  // стена, подоконник и галерея — unlit: прожектор луча (`beam.ts`) бьёт из фонаря чуть выше
  // подоконника и с пары метров высветил бы их белыми пятнами
  const wall = Material.unlit({ color: C.wall })
  const sill = Material.unlit({ color: C.sill })
  const brass = Material.lit({ color: C.brass, roughness: 0.35, metallic: 1, emissive: C.glow })
  const glass = Material.unlit({ color: C.glass, map: glassTexture(), transparent: true })
  const iron = Material.unlit({ color: C.iron })
  const Y = LAMP.y
  lantern.length = 0
  const n = ROOM.corners.length

  const bars: Bars = new Map()

  // стойки переплёта по углам: тёмный брус и латунная кромка изнутри
  for (const a of ROOM.corners) {
    const h = ROOM.top - ROOM.sill
    const [x, z] = around(a, ROOM.glassR)
    const [bx, bz] = around(a, ROOM.glassR - 0.11)
    bar(bars, "lantern-post", frame, [x, Y + ROOM.sill + h / 2, z], -a, [0.17, h, 0.2])
    bar(bars, "lantern-brass", brass, [bx, Y + ROOM.sill + h / 2, bz], -a, [0.05, h, 0.03])
  }

  // сплошные пояса — ломаные с усовыми стыками на углах: стена под окном, подоконник, латунная полоса
  // по стене, латунный поручень внутри; снаружи — поручень и перекладина галереи
  const runs: Runs = new Map()
  const ring = (r: number): P2[] => ROOM.corners.map((a) => around(a, r))
  const wallH = ROOM.sill - ROOM.wallLow
  run(runs, "lantern-wall", wall, ring(ROOM.glassR), Y + ROOM.wallLow + wallH / 2, wallH, 0.12)
  // наружная грань подоконника — на 1 см внутри стены (иначе совпадала с её гранью: z-fighting снаружи)
  run(runs, "lantern-sill", sill, ring(ROOM.glassR - 0.13), Y + ROOM.sill, 0.12, 0.36)
  run(runs, "lantern-rail", brass, ring(ROOM.glassR - 0.07), Y + ROOM.sill - 0.32, 0.05, 0.03)
  run(runs, "lantern-rail", brass, ring(ROOM.glassR - ROOM.railIn), Y + ROOM.rail, 0.07, 0.07)
  run(runs, "gallery-rail", iron, ring(ROOM.galleryR), Y + ROOM.galleryTop, 0.08, 0.1)
  run(runs, "gallery-rail", iron, ring(ROOM.galleryR), Y + ROOM.galleryMid, 0.04, 0.04)

  for (let i = 0; i < n - 1; i++) {
    const a = ROOM.corners[i], b = ROOM.corners[i + 1]
    const g0 = around(a, ROOM.glassR), g1 = around(b, ROOM.glassR)
    const s0 = around(a, ROOM.glassR - 0.12), s1 = around(b, ROOM.glassR - 0.12)
    const r0 = around(a, ROOM.glassR - ROOM.railIn), r1 = around(b, ROOM.glassR - ROOM.railIn)
    // стекло грани
    beamBetween(bars, "lantern-glass", g0, g1, Y + (ROOM.sill + ROOM.top) / 2, ROOM.top - ROOM.sill, 0.01, glass)
    // кронштейны поручня: на широком окне по два, на боковых гранях по одному
    const ks = Math.abs(b - a) > 60 ? [0.22, 0.78] : [0.5]
    for (const k of ks) {
      const m = (t: P2, u: P2): P2 => [t[0] + (u[0] - t[0]) * k, t[1] + (u[1] - t[1]) * k]
      // кронштейн ниже поручня (стойка у стены не выглядывает из-за поручня сверху), под поручнем — шейка
      // до его середины: поручень не висит над кронштейном с зазором; стойка — от верха подоконника
      const by = ROOM.rail - 0.12
      beamBetween(bars, "lantern-brass", m(r0, r1), m(s0, s1), Y + by, 0.04, 0.04, brass)
      const [rx, rz] = m(r0, r1)
      bar(bars, "lantern-brass", brass, [rx, Y + (by + ROOM.rail) / 2, rz], 0, [0.035, ROOM.rail - by, 0.035])
      const [x, z] = m(s0, s1)
      const sy = ROOM.sill + 0.06
      bar(bars, "lantern-brass", brass, [x, Y + (by + 0.02 + sy) / 2, z], 0, [0.04, by + 0.02 - sy, 0.04])
    }
  }

  // наружная галерея: поручень и перекладина, балясины — тоже брусья железа
  const spots: { x: number; z: number }[] = []
  for (let i = 0; i < n - 1; i++) {
    const p = around(ROOM.corners[i], ROOM.galleryR), q = around(ROOM.corners[i + 1], ROOM.galleryR)
    const len = Math.hypot(q[0] - p[0], q[1] - p[1])
    const cnt = Math.max(1, Math.round(len / ROOM.balusterStep))
    for (let j = 0; j < cnt; j++) {
      const k = j / cnt
      spots.push({ x: p[0] + (q[0] - p[0]) * k, z: p[1] + (q[1] - p[1]) * k })
    }
  }
  const bh = ROOM.galleryTop - ROOM.deck
  for (const s of spots) bar(bars, "gallery-iron", iron, [s.x, Y + ROOM.deck + bh / 2, s.z], 0, [0.05, bh, 0.05])
  lantern.push(...instanceBars(bars), ...meshRuns(runs))

  // пол комнаты и палуба галереи — один восьмигранник; лампа — пьедестал, светящаяся линза, колпак.
  // С плана ночи лампа за спиной камеры, видна только на проезде (`intro.ts`): луч бьёт из неё.
  const L = ROOM.lens
  lantern.push(
    Mesh.cylinder({ name: "lantern-floor", radius: ROOM.galleryR + 0.25, edges: 8, position: [LAMP.x, Y + ROOM.deck - 0.06, LAMP.z], eulerAngles: [0, 22.5, 0], scale: [1, 0.12, 1], material: wall, castShadows: false }),
    Mesh.cylinder({ name: "lamp-pedestal", radiusBottom: 0.42, radiusTop: 0.24, edges: 8, position: [LAMP.x, Y + (ROOM.deck - L.h / 2) / 2, LAMP.z], scale: [1, -L.h / 2 - ROOM.deck, 1], material: brass, castShadows: false }),
    Mesh.cylinder({ name: "lamp-lens", radius: L.r, edges: 12, position: [LAMP.x, Y, LAMP.z], scale: [1, L.h, 1], material: Material.lit({ color: C.lens, roughness: 0.2, emissive: L.glow }), castShadows: false }),
    Mesh.cylinder({ name: "lamp-cap", radiusBottom: L.r * 0.7, radiusTop: 0.06, edges: 12, position: [LAMP.x, Y + L.h / 2 + 0.15, LAMP.z], scale: [1, 0.3, 1], material: brass, castShadows: false }),
  )

  scene.add(...lantern)
}

/** Создаёт ночную сцену: небо, луна, туман, постобработка, фонарная комната, камера. Открывает `src/boot.ts`. */
export const createWorld = (): Scene => {
  if (VIDEO.dark) Object.assign(ATMOS.calm, CALM_DARK)
  const a = ATMOS.calm
  const scene = new Scene({
    // 3D в 0,75 разрешения (UI нативный), под нагрузкой движок сам ужимает ниже; headless игнорирует
    renderScale: RENDER.scale,
    dynamicResolution: RENDER.dynamic,
    skybox: "#30508a",
    fog: fogOptions(0.2, 0, a.fog),
    environmentIntensity: a.env,
    postProcessing: {
      toneMapping: "aces",
      bloom: { ...POST.bloom, dirt: dirtTexture(), dirtStrength: DIRT.dry },
      vignette: POST.vignette,
      whiteBalance: { temperature: a.temperature, tint: 0 },
      exposure: a.exposure,
    },
  })

  // лунный свет — холодный и мягкий, сзади-сбоку: вода читается, но не пересвечена. Без теней: прохода
  // теней ночью нет вовсе (`castShadows` у башни, домиков, причала — только для солнца рассвета, `finale.ts`)
  scene.add(Light.sun({ direction: MOON_DIR, color: hex(a.moon), intensity: a.moonLux, shadowsQuality: 0 }))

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
  // берега залива по краям кадра и огни деревни — `coast.ts`
  coast(scene)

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
