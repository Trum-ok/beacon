// Вступление (#66, пролог — #125, #166) на `phase` = `intro` → `start`: ~16 с без слов объясняют игру —
// сначала мы корабль, которого спасает маяк, потом становимся маяком.
//   0–4 с   темнота: общий план снаружи — лодка с огоньком на мачте идёт прямо в полосу тумана (`FOG`), в
//           нём по курсу — скала, её не видно; впереди тёмный маяк; камера съезжает за корму (лодка
//           целиком внизу кадра — «это мы»);
//   4–7 с   луч ищет: фонарь занимается — пара вспышек-осечек (`IGNITE`) и ровный свет, луч скользит по
//           воде, проходит мимо (туман на миг теплеет) и возвращается;
//   7–8 с   нас нашли: луч ложится на палубу (кадр теплеет);
//   8–12 с  скала (`ROCK_BEAT`): пятно уходит вперёд по курсу в туман — туман в луче редеет и теплеет, из
//           него проступает скала прямо по носу, на ней чайка; луч держит её (камера присматривается),
//           лодка круто отворачивает; вне луча скала снова тонет в тумане;
//   12–16 с чайка вспархивает со скалы в луче и неспешно летит к фонарю, камера —
//           за ней; чайка заслоняет огонь и отваливает вбок — луч разворачивается прямо в камеру (`BLIND`),
//           слепит, и под полным светом (`FLASH`) мы уже в фонарной комнате — план ночи `CAMERA`
//           (камера чуть отъезжает — `SETTLE`).
// Лодка и чайка пролога — детальные (`hero.ts`): камера в паре метров от них.
// Стык: на плане внизу огонёк нашей лодки идёт в гавань, чайка сидит на поручне, на экране старт.
// Ведёт всё одно значение `Timeline` 0…1 (`tl.animate`) — такие треки играют на всех хостах, в headless
// тоже: пролог кадр в кадр. Позы — функции времени пролога `ms` (лодка, пятно, чайка, камера — сплайны).
// Луч до старта на игру не влияет: пролог светит им сам (`beamOverride`), `spot` не трогает. Луч игрока
// (`spot` от наклона) в прологе не виден: кто откликается на свет, читает `beamAt()` (`beam.ts`), а не
// `spot`; на входе в комнату пятно пролога уже у `spot` — один луч переходит в другой без скачка.
// До пролога — загрузочный экран (`loading`, `ui/start.ts`): камера стоит, пока грузятся модели берега и
// пролога и греются шейдеры, иначе проезд подлагивал на компиляции и выгрузке в GPU (#130).
// Касание пропускает (`ui/start.ts` → `endIntro("skip")`): камера встаёт на план, лодка и чайка — как на стыке.
// На повторе («Ещё ночь») `phase` из `dawn` сразу уходит в `night` — пролога нет.
import { LAMP } from "../core/controls"
import { bus, evt } from "../core/events"
import { endIntro } from "../core/night"
import { daylight, loadStep, loading, phase, spot, weather } from "../core/state"
import { waveAt, type WavePoint } from "../core/wave"
import { GATE, GATE_RADIUS, foamTexture, kit, modelParts, revealRock, rocks as bayRocks } from "./bay"
import { beamOverride } from "./beam"
import { MIST, Mist, ROOM, bridge, type Bridge } from "./bridge"
import { VIDEO } from "../core/video"
import { farBoat, farBoatMaterials, type FarBoatKind } from "./far-boats"
import { GULLS, heldPerch } from "./gulls"
import { glance, HERO_BOAT, heroBoat, heroFlap, heroFold, heroGull, type HeroGull } from "./hero"
import { BOAT_LOOK, HERO_BERTH, heroAt } from "./ships"
import { along, shore, type Shore, type V3 } from "./shore"
import { waveTime } from "./weather"
import { CAMERA, PERCH, hex, setFov, showLantern } from "./world"

/** Длина пролога, мс. */
const DURATION = 16000

/** Загрузочный экран до пролога, мс: не короче `min` (не мелькает), не дольше `max` (слабый телефон
 *  или зависшая загрузка — играем как есть). */
const LOADING = { min: 700, max: 6000 }

/** Такты пролога, мс: фонарь вспыхнул, луч на палубе, луч на скале, чайка вспорхнула, (под светом входа)
 *  чайка уже на поручне. */
const BEAT = { lamp: 4000, found: 7000, rock: 8300, gull: 12000, perch: 15350 }

/** Фонарь занимается (мс от `BEAT.lamp` → сила луча): две осечки и ровный свет, как лампа, которую
 *  разжигают, — а не выключатель. Между ключами — линейно. */
const IGNITE: [number, number][] = [[0, 0], [70, 0.75], [160, 0.08], [260, 0.9], [360, 0.3], [480, 0.55], [800, 1]]

/** Скала в луче (мс пролога): пятно с пути лодки уходит на скалу за `in`, держит её до `out[0]` и за
 *  `out` возвращается вести лодку. Камера в это время присматривается: взгляд к скале на долю `look`,
 *  fov уже на `zoom`°. На скале пятно чуть гуляет (`sway` м) — луч держит рука. */
const ROCK_BEAT = { in: [7700, 8500], out: [12300, 13100], look: 0.4, zoom: 7, sway: 0.8 }

/** Путь лодки — ключи равномерно по прологу (0…16 с): ~2,6 м/с прямо на скалу (`ROCK`) в тумане; луч
 *  показал скалу (~8,3 с) — круто отворачивает от неё влево (к +x) и правит к гавани, проходит в ~8 м.
 *  После пролога идёт сама к воротам. */
const BOAT_PATH: V3[] = [
  [-12, 0, -100], [-11, 0, -94.1], [-10, 0, -88.2], [-9, 0, -82.3],
  [-7.6, 0, -76.6], [-3.5, 0, -71.5], [1.5, 0, -66.5], [5.6, 0, -60.5],
]

/** Камера за кормой лодки (м от середины, в осях лодки: назад, вбок вправо, вверх): лодка целиком в
 *  нижней трети кадра, мачта с огнём и чайкой — над ней; смотрит вперёд на маяк, горизонт выше середины. */
const DECK = { back: 8.5, side: 2.2, up: 4.2, look: 40, lookUp: 5.5, fov: 50 }

/** Первый план — снаружи, шире и выше (`DECK` × это), смотрит на саму лодку (`look` м вперёд от неё);
 *  стоит `hold` мс, к `until` мс съезжает в `DECK`. */
const OPEN = { back: 2, side: 3.2, up: 2, look: 4, lookUp: 2.5, hold: 700, until: 3800, fov: 46 }

/** Фонарь на мачте лодки пролога (`hero.ts`, до масштаба, нос — +z) — на самой мачте, а не над ней (у
 *  кораблей ночи огонь `BOAT_LOOK.lantern` висит выше — метка издалека). */
const MAST_LAMP: V3 = HERO_BOAT.lamp

/** Ореол огня на мачте лодки: размер, м; альфа тусклого (до луча) и зажжённого. */
const BOAT_HALO = { size: 1.5, dim: 0.4, lit: 0.7, color: [255, 190, 110] }

/** Скала прямо по курсу лодки (~17 м в 8 с): стоит всё время, тёмная в тумане; свет на неё ложится, когда
 *  пятно ближе `reveal` м, целиком — ближе 0,6 × `reveal`. */
const ROCK = { at: [-5.5, 0, -62] as V3, r: 1.8, reveal: 8 }

/** Где на скале сидит чайка (от `ROCK.at`, м: x, высота, z) — на макушке глыбы. */
const ROCK_GULL: V3 = [0.2, 3.1, 0]

/** Туман вокруг скалы — мягкие клубы лицом к камере; передние стелются низко — в луче над ними выходят
 *  макушка скалы и чайка. Клуб: к камере от скалы, м (минус — за скалой), вбок,
 *  высота, размер, м; альфа ночью. Передние в луче редеют (× `thin`) — скала проступает, задние теплеют и
 *  гуще (× `back`) — светятся за ней, скала читается силуэтом. Туман теплеет, когда пятно ближе `reach` м;
 *  клубы чуть плывут (`drift` м за `period` с). Камера ближе `near` м — туман гаснет (камера в нём на
 *  взлёте чайки). */
const FOG = {
  puffs: [
    [4.5, -3, 0.9, 9, 0.85], [5, 3, 1.1, 10, 0.85], [3.8, 0, 0.8, 7.5, 0.8],
    [2, -7.5, 1.2, 9, 0.65], [2.2, 7.5, 1.4, 9, 0.65],
    [-3.5, -2, 3, 12, 0.7], [-3.2, 3.5, 2, 11, 0.7], [-1, -10, 1.8, 10, 0.55], [-1, 10, 2, 10, 0.55],
  ] as [number, number, number, number, number][],
  night: [172, 190, 224], lit: [255, 228, 176], thin: 0.3, back: 1.45, reach: 10, drift: 0.7, period: 9, near: [5, 12],
}

/** Скала вблизи — тёмный мокрый камень (#139): в пятне луча светлый лунный камень скал ночи пересвечен,
 *  поэтому база тёмная, проступая, только чуть светлеет (`dark` → `lit`); глянец мокрого (`roughness`)
 *  даёт блики луча на гранях, едва заметное свечение (`glow`) держит силуэт вне пятна. */
const ROCK_LOOK = { dark: [22, 28, 40], lit: [52, 62, 80], roughness: 0.42, glow: "#0c1018" }

/** У горизонта по курсу пролога (#139): кораблики и соседний маяк залива (`horizon.ts`) стоят за спиной
 *  камеры пролога — она смотрит с моря на маяк, — поэтому свои. Кораблики — низкополигональные силуэты
 *  без огней (`far-boats.ts`): x, z, м, вид, длина, м, ход по X, м/с (знак — курс). Маяк-сосед — ядро под
 *  bloom (`core` м, HDR-оттенок `warm`) с ореолом, вспыхивающим раз в `period` с. Только снаружи, до
 *  входа в комнату. */
const FAR_LIGHTS = {
  boats: [
    [-230, 430, "sail", 13, 4], [-60, 510, "steam", 14, -3], [170, 410, "sail", 12, -5], [300, 480, "steam", 14, 3.5],
  ] as [number, number, FarBoatKind, number, number][],
  rock: { deg: 3, period: 4.2 },
  warm: [24, 11, 3] as V3,
  beacon: { at: [-400, 16, 380] as V3, core: 9, halo: [60, 170], period: 6, pulse: 0.12 },
}

/** Части скалы, как у скал ночи (`bay.ts`): глыба и камень поменьше сбоку — x, z, ширина, высота
 *  (доли радиуса `ROCK.r`), поворот, °. */
const ROCK_PARTS: [number, number, number, number, number][] = [
  [0, 0, 0.85, 1.5, 20],
  [0.75, 0.35, 0.43, 0.8, 140],
]

/** Пятно луча, пока ищет (4–7 с): ключи равномерно по времени — слева издалека, мимо лодки по курсу
 *  (~15 м впереди), вправо и обратно на палубу (последний ключ — лодка в 7 с). */
const SWEEP: V3[] = [[-34, 0, -64], [-8, 0, -74], [18, 0, -80]]

/** С 7 с пятно ведёт лодку: ложится на её путь на `lead` мс вперёд (с `from` мс, растёт за `leadIn` мс).
 *  `from` — пятно сразу перед носом, не под камерой (#139): камера внутри конуса луча видела его
 *  дымку во весь кадр — ночь выцветала в серо-бежевую. */
const LEAD = { from: 2600, lead: 3200, leadIn: 1600 }

/** На какую точку поручня (`PERCH.spots`) садится чайка пролога: ближняя к середине — на плане ночи
 *  крайнюю закрывает стойка окна. */
const PERCH_SPOT = 1

/** Полёт чайки со скалы (12 с … вход): ключи сплайна в осях «на маяк» от макушки скалы — вперёд к маяку,
 *  вбок, вверх, м. Набирает высоту к маяку, проходит прямо перед фонарём (камера за ней — чайка
 *  заслоняет огонь) и отваливает вбок-вверх — открывает луч. До маяка не долетает: ~17 м за ~3,4 с,
 *  ~5 м/с — неспешно, как настоящая; на поручне она уже за светом входа. */
const FLIGHT: V3[] = [
  [0, 0, 0], [0.8, 0.15, 0.55], [3, 0.7, 1.7], [6.5, 0.8, 2.8], [10, 0.2, 3.6], [13, -0.6, 4.1], [15.5, -3, 5.2], [17, -6, 6.5],
]
const GULL_PATH = (from: V3): V3[] => {
  const dx = LAMP.x - from[0]
  const dz = LAMP.z - from[2]
  const l = Math.hypot(dx, dz) || 1
  const fx = dx / l
  const fz = dz / l
  return FLIGHT.map(([f, r, u]): V3 => [from[0] + fx * f + fz * r, from[1] + u, from[2] + fz * f - fx * r])
}

/** Камера за чайкой: от кормы (`from`) за `join` мс догоняет её — `back` м позади на линии «чайка → фонарь»,
 *  выше на `up` и вбок на `side` (крылья видны сверху на три четверти); к `center` уходит точно за чайку —
 *  она заслоняет фонарь. С `peel` мс камера летит дальше прямо к фонарю (`speed` м/с), а чайка отваливает;
 *  с пути чайки на прямую камера переходит за ±`blend` мс. */
const FLY = { from: BEAT.gull, join: 1200, back: 2.6, up: 0.8, side: -1.3, center: [12900, 13900], peel: 14350, blend: 350, speed: 5, fov: [50, 44] }

/** Луч в глаза: с `at[0]` по `at[1]` мс пятно уходит за спину камеры на продолжение линии «фонарь → камера»
 *  — луч разворачивается прямо в объектив, огонь фонаря разгорается (`glow` × размер). Ослепило — это и
 *  есть переход в комнату (`FLASH`). `far` — дальше камеры по лучу не больше, чем во столько раз. */
const BLIND = { at: [14550, 15050], glow: 7, far: 3 }

/** Вход через свет фонаря, мс пролога: луч бьёт в камеру, кадр заливает тёплым светом (`rise`), под полным
 *  светом (`swap`) снаружи разом сменяется рамой комнаты и камера разворачивается на план ночи — свет
 *  гаснет (`fall`). Цвет — тёплый свет лампы. */
const FLASH = { rise: [14750, 15250], swap: 15350, fall: [15420, 15950], color: [255, 228, 175], peak: 1 }

/** В комнате под гаснущим светом входа камера чуть отъезжает к плану ночи: fov от `CAMERA.fov` + `fov`°
 *  (уже) к `CAMERA.fov` к концу пролога — кадр «раскрывается», а не встаёт рывком. */
const SETTLE = { fov: -6 }

/** Луч лёг на палубу: кадр на миг теплеет (доля света `FLASH`) — пик `peak`, держится `hold` до `gone` мс.
 *  Едва (#139): квад красит весь кадр, уже при 0,05 ночь выцветала в серо-бежевую — тёплое остаётся пятну
 *  луча и лодке, небо и дальняя вода синие. */
const FOUND = { peak: 0.015, hold: 0.005, at: [7000, 7250], dim: 8200, gone: 9600 }

/** Огонь маяка снаружи — светящийся ореол на фонаре (виден с моря), м: размер на расстоянии `far` и
 *  наименьший; вспыхивает на `BEAT.lamp` ярче (`burst`) и оседает. */
const LAMP_GLOW = { size: 11, far: 90, min: 1.2, burst: 1.6, burstFor: 1300, ahead: 3, color: [255, 226, 160] }

/** После пролога лодка сама идёт в гавань: ход, м/с; поворот, °/с; ход в гавани, м/с (у места сбавляет).
 *  Ближе `GATE_RADIUS` к воротам — к своему месту `HERO_BERTH` (`ships.ts`), по пути сжимается к его
 *  `size`, как лодки ночи; там встаёт носом к пирсу и всю ночь качается на швартовах. */
const SAIL = { speed: 3.4, turn: 30, harbor: 2.2 }

/** Чайка на стыке сидит на поручне; на старте ночи улетает за `leave` с. */
const PERCHED = { leave: 3 }

/** Масштаб чайки пролога: на скале крупнее (`rock` — с палубы до неё ~15–20 м, в 0,55 читалась точкой), в
 *  полёте — `fly` (камера в паре метров); переход за первые `shrink` мс взлёта, пока камера её догоняет. К
 *  посадке — `GULLS.perchScale`. */
const GULL_SCALE = { rock: 1.5, fly: 0.55, shrink: 1300 }

/** Взлёт чайки, мс от `BEAT.gull`: присела (`crouch`), крылья раскрываются за `open`; на взлёте машет
 *  часто и широко (`takeoffFlap` рад/с ≈ 3,5 Гц, `takeoffAmp`°), к `cruise` мс — ровный крейсерский взмах
 *  (`flap` ≈ 2,5 Гц, `amp`°); короткое парение `glide` (мс от взлёта) — перед фонарём. В луче (тёплая) —
 *  первые `litFor` мс. */
const TAKEOFF = { crouch: 200, open: 300, takeoffFlap: 22, takeoffAmp: 52, flap: 16, amp: 42, cruise: [500, 1300], glide: [1500, 1800, 2050, 2300], litFor: 900 }

/** Штурвал и стекло рубки в ролике (`bridge.ts`): штурвал опережает курс на `ahead` мс и чуть гуляет
 *  (`wobble` рад); капли теплеют, когда пятно у лодки ближе `near` м. Луч на скале — из рубки камера
 *  присматривается чуть-чуть (`zoom`°; наезд крупнее в ролике резал глаз, 29.11); взгляд к
 *  ней — на долю `look` (меньше `ROCK_BEAT.look`: стойка окна). Выход из рубки (`exit`, мс): вперёд сквозь
 *  стекло (`z`) и вверх над носом (`y`, позже — не задевая брус) к `ROOM.out`; оттуда камера подхватывает
 *  чайку, как с кормы. */
const HELM = { ahead: 900, wobble: 0.05, near: [3, 12], zoom: 6, look: 0.22, exit: { z: [10800, 11900], y: [11300, 12300] } }

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const deg = (r: number): number => (r * 180) / Math.PI
/** Угол в (−π, π]. */
const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))

/** Сила луча на `ms` пролога: темно до `BEAT.lamp`, фонарь занимается по `IGNITE`, дальше ровно. */
const powerAt = (ms: number): number => {
  const t = ms - BEAT.lamp
  if (t <= 0) return 0
  for (let i = 1; i < IGNITE.length; i++) {
    const [t1, p1] = IGNITE[i]
    if (t < t1) {
      const [t0, p0] = IGNITE[i - 1]
      return lerp(p0, p1, (t - t0) / (t1 - t0))
    }
  }
  return 1
}

/** Луч на скале 0…1 (`ROCK_BEAT`). */
const onRockAt = (ms: number): number => smooth(ROCK_BEAT.in[0], ROCK_BEAT.in[1], ms) * (1 - smooth(ROCK_BEAT.out[0], ROCK_BEAT.out[1], ms))

/** Свет входа 0…1 на `ms` пролога. */
const flashAt = (ms: number): number => smooth(FLASH.rise[0], FLASH.rise[1], ms) * (1 - smooth(FLASH.fall[0], FLASH.fall[1], ms))
/** Тёплый свет «нас нашли» 0…1 (доля `FLASH`). */
const foundAt = (ms: number): number => {
  const up = smooth(FOUND.at[0], FOUND.at[1], ms)
  const down = lerp(1, FOUND.hold / FOUND.peak, smooth(FOUND.at[1], FOUND.dim, ms)) * (1 - smooth(FOUND.dim, FOUND.gone, ms))
  return FOUND.peak * up * down
}

/** Где лодка в `ms` пролога (на сплайне `BOAT_PATH`). */
const boatAt = (ms: number): V3 => along((i) => BOAT_PATH[i], BOAT_PATH.length, clamp01(ms / DURATION))
/** Курс лодки, рад (0 — к +z, нос модели), по касательной к пути. */
const headingAt = (ms: number): number => {
  const a = boatAt(ms - 60)
  const b = boatAt(ms + 60)
  return Math.atan2(b[0] - a[0], b[2] - a[2])
}
/** Курс для камеры за кормой: та же касательная, но по хорде ±`CAM_HEADING` мс. На ключах `BOAT_PATH`
 *  кривизна сплайна ломается — камера на коротком курсе дёргалась (угловая скорость меняла знак за
 *  кадр); широкая хорда усредняет поворот, и камера поворачивает вслед за лодкой плавно. */
const CAM_HEADING = 800
const camHeadingAt = (ms: number): number => {
  const a = boatAt(ms - CAM_HEADING)
  const b = boatAt(ms + CAM_HEADING)
  return Math.atan2(b[0] - a[0], b[2] - a[2])
}

/** Мировая точка из осей лодки в (x, z) с курсом `h`: `f` — вперёд, `r` — вправо (правый борт — −x модели). */
const onBoat = (x: number, z: number, h: number, f: number, r: number, y: number): V3 => {
  const s = Math.sin(h)
  const c = Math.cos(h)
  return [x + s * f - c * r, y, z + c * f + s * r]
}

/** Радиальный ореол: тёплое ядро, мягкий край. */
const glowTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 240
      px[k + 2] = 200
      px[k + 3] = Math.round(255 * (0.55 * Math.pow(1 - r, 6) + 0.45 * Math.pow(1 - r, 2)))
    }
  return Texture.fromPixels(N, N, px)
}

/** Клуб тумана: белый, мягкий край, неровная плотность (комки) — не круглая «таблетка». */
const fogTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N - 0.5
      const y = (j + 0.5) / N - 0.5
      const lump = 0.5 + 0.18 * Math.sin(x * 17 + 1.3) * Math.sin(y * 13 + 0.4) + 0.12 * Math.sin((x + y) * 29 + 2.1)
      const r = Math.min(1, Math.hypot(x, y * 1.35) * 2 * (1.1 - 0.25 * lump))
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 255
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 1.7) * (0.7 + 0.3 * lump))
    }
  return Texture.fromPixels(N, N, px)
}

/** Точка на макушке скалы, где сидит чайка. */
const ROCK_TOP: V3 = [ROCK.at[0] + ROCK_GULL[0], ROCK.at[1] + ROCK_GULL[1], ROCK.at[2] + ROCK_GULL[2]]

const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }

/** Своя качка лодки пролога поверх волны (в тихом начале волна почти плоская — лодка шла «по рельсам»):
 *  крен, дифферент и рыскание — синусы несоразмерных частот (рад и м, `rate` — рад/с), плюс крен в
 *  поворот (`heel` — рад на рад/с поворота). */
const SWAY = { roll: 0.075, pitch: 0.035, yaw: 0.03, bob: 0.13, rate: 1.15, heel: 0.15, heelMax: 0.09 }

/** Пролог и проезд камеры на `phase` = `intro`; касание пропускает. Подключает `src/boot.ts` после `Clock`. */
export class Intro extends System<"intro"> {
  private tl: Animation | null = null
  private shore!: Shore
  private flash!: Mesh
  private flashQ = -1
  private glow!: Mesh
  private glowQ = -1
  private boat!: Node
  /** Качка лодки в текущем кадре (`swayAt`). */
  private sway = { roll: 0, pitch: 0, yaw: 0, dy: 0 }
  private lantern!: Mesh
  /** Рубка изнутри — только в ролике (`VIDEO.bridge`, `bridge.ts`). */
  private bridge: Bridge | null = null
  /** Скалы в дымке — только в ролике с мостика (`bridge.ts`, `MIST`). */
  private mist: Mist | null = null
  private mistBay = false
  private rock!: Node
  private stone!: Material
  private stoneQ = -1
  private far!: Node
  private farBoats: Node[] = []
  private beaconCore!: Mesh
  private beaconHalo!: Mesh
  private beaconQ = -1
  private foam!: Mesh
  private fog: Mesh[] = []
  private fogQ: number[] = []
  private gull!: HeroGull
  private halo!: Mesh
  private haloQ = -1
  private flapAt = 0
  private flapMs = 0
  private blind = 0
  private gullPath: V3[] = []
  private beats = new Set<string>()
  private done = false
  private wasOutside = false
  private warmed = false
  private prepared = false
  private startedAt = 0
  private loads: Promise<unknown>[] = []
  /** После пролога: лодка идёт в гавань сама (x, z, курс; `inside` — у ворот и дальше к месту, `from` м до
   *  места на входе; `moored` — встала), чайка на поручне. */
  private sail = { x: 0, z: 0, h: 0, on: false, t: 0, inside: false, from: 1, moored: false, lamp: -1 }
  private perch = { on: false, leave: 0, t: 0 }

  protected onAttach(): void {
    this.shore = shore(this.scene)
    this.shore.show(true)
    this.shore.follow(BOAT_PATH[0], false)
    // свет входа: квад прямо перед камерой, поверх всего (без глубины)
    this.flash = Mesh.plane({
      name: "intro-flash",
      scale: 4,
      material: Material.unlit({ color: "#00000000", transparent: true, depthTest: false, depthWrite: false, doubleSided: true }),
      castShadows: false,
      receiveShadows: false,
    })
    // огонь маяка снаружи: ореол на фонаре лицом к камере
    this.glow = Mesh.plane({
      name: "intro-lamp",
      normal: [0, 0, 1],
      material: Material.unlit({ color: "#ffffff00", map: glowTexture(), transparent: true, depthWrite: false, doubleSided: true }),
      castShadows: false,
      receiveShadows: false,
    })
    this.glow.position = [LAMP.x, LAMP.y, LAMP.z]
    this.glow.visible = false

    // лодка пролога — детальная (`hero.ts`): камера в паре метров, модель пака тут угловата; тусклый огонь на мачте
    const hero = heroBoat()
    this.boat = hero.node
    this.boat.name = "intro-boat"
    this.lantern = hero.lantern
    this.boat.scale = BOAT_LOOK.size
    if (VIDEO.bridge) {
      this.bridge = bridge(this.boat)
      evt("intro", "bridge")
    }
    // ореол огня на мачте: лодку видно в темноте с первого кадра
    this.halo = Mesh.plane({
      name: "intro-boat-halo",
      normal: [0, 0, 1],
      material: Material.unlit({ color: "#ffffff00", map: glowTexture(), transparent: true, depthWrite: false, doubleSided: true }),
      castShadows: false,
      receiveShadows: false,
    })

    // скала по курсу: стоит в тумане, проступает, только пока на ней пятно (как ночью)
    this.rock = new Node()
    this.rock.name = "intro-rock"
    this.rock.position = ROCK.at
    const stone = (this.stone = Material.lit({ color: hex(ROCK_LOOK.dark), roughness: ROCK_LOOK.roughness, emissive: ROCK_LOOK.glow }))
    const rockLoad = Model.load(asset("../../assets/models/rock_cluster.glb"))
    const rocks = kit(rockLoad)
    // загрузочный экран ждёт и модели пролога: `kit` подписан раньше — к этому моменту копии уже в сцене
    this.loads = [this.shore.ready, rockLoad]
    for (const [px, pz, w, h, yaw] of ROCK_PARTS)
      rocks.use((m) => {
        m.name = "intro-rock-stone"
        m.castShadows = false
        m.position = [px * ROCK.r, 0, pz * ROCK.r]
        m.scale = [w * ROCK.r, h * ROCK.r, w * ROCK.r]
        m.eulerAngles = [0, yaw, 0]
        for (const part of modelParts(m)) part.setMaterial(stone)
        this.rock.add(m)
      })
    this.foam = Mesh.plane({
      name: "intro-rock-foam",
      normal: [0, 1, 0],
      position: [ROCK.at[0], 0.12, ROCK.at[2]],
      scale: [ROCK.r * 3.4, 1, ROCK.r * 3.4],
      material: Material.unlit({ color: "#eaf2ff00", map: foamTexture(), transparent: true, depthWrite: false }),
      castShadows: false,
    })
    this.foam.visible = false
    // туман вокруг скалы: клубы лицом к камере (`FOG`)
    const fogMap = fogTexture()
    for (let i = 0; i < FOG.puffs.length; i++) {
      this.fog.push(
        Mesh.plane({
          name: "intro-rock-fog",
          normal: [0, 0, 1],
          material: Material.unlit({ color: "#ffffff00", map: fogMap, transparent: true, depthWrite: false, doubleSided: true }),
          castShadows: false,
          receiveShadows: false,
        }),
      )
      this.fogQ.push(-1)
    }
    // ролик с мостика: скала по курсу и ещё несколько скал залива — тёмные силуэты в клочьях тумана, луч
    // показывает их по одной (`MIST`)
    if (this.bridge) {
      const mist = (this.mist = new Mist(fogMap))
      mist.add(ROCK.at, ROCK.r, null)
      for (const [x, z, r] of MIST.rocks) {
        const node = new Node()
        node.name = "bridge-mist-rock"
        node.position = [x, 0, z]
        const mat = Material.lit({ color: hex(MIST.dark), roughness: ROCK_LOOK.roughness, emissive: ROCK_LOOK.glow })
        for (const [px, pz, w, h, yaw] of ROCK_PARTS)
          rocks.use((m) => {
            m.name = "bridge-mist-stone"
            m.castShadows = false
            m.position = [px * r, 0, pz * r]
            m.scale = [w * r, h * r, w * r]
            m.eulerAngles = [0, yaw + x * 37, 0]
            for (const part of modelParts(m)) part.setMaterial(mat)
            node.add(m)
          })
        mist.node.add(node)
        mist.add([x, 0, z], r, mat)
      }
      this.scene.add(mist.node)
    }

    // чайка на макушке скалы — детальная (`hero.ts`): крупный план, у стайки над заливом риг проще
    this.gull = heroGull("intro-gull")

    // у горизонта по курсу: кораблики-силуэты и маяк-сосед (ядро под bloom + ореол лицом к камере)
    this.far = new Node()
    this.far.name = "intro-far-lights"
    const halo = glowTexture()
    const F = FAR_LIGHTS
    const boatMats = farBoatMaterials()
    for (const [x, z, kind, len, v] of F.boats) {
      const b = farBoat("intro-far-boat", kind, boatMats)
      b.position = [x, 0, z]
      b.scale = [len, len, len]
      b.eulerAngles = [0, v > 0 ? 0 : 180, 0]
      this.far.add(b)
      this.farBoats.push(b)
    }
    const B = F.beacon
    this.beaconCore = Mesh.sphere({ name: "intro-far-beacon", radius: B.core / 2, widthSegments: 6, heightSegments: 4, position: B.at, castShadows: false })
    this.beaconCore.material = Material.lit({ color: "#000000", emissive: F.warm })
    this.beaconHalo = Mesh.plane({
      name: "intro-far-beacon-halo",
      normal: [0, 0, 1],
      position: B.at,
      material: Material.unlit({ color: "#ffe2a8ff", map: halo, transparent: true, depthWrite: false }),
      castShadows: false,
      receiveShadows: false,
    })
    this.far.add(this.beaconCore, this.beaconHalo)

    this.scene.add(this.boat, this.halo, this.rock, this.foam, ...this.fog, this.gull.node, this.far, this.glow, this.flash)
    this.gullPath = GULL_PATH(ROCK_TOP)

    // старт ночи: чайка с поручня улетает к стайке
    bus.on("night", () => {
      if (this.perch.on && this.perch.leave === 0) this.perch.leave = 1e-6
    })
  }

  update(): void {
    if (!this.warmed) {
      this.warmed = true
      this.startedAt = Date.now()
      beamOverride.on = true
      this.pose(0)
      // под загрузочным экраном рисуются рама и стекло комнаты (вдали, внутри башни) и квад света — их
      // буферы и текстуры уходят в GPU сейчас, а не в миг входа (был рывок у стекла)
      showLantern(true)
      this.light(1 / 255, this.scene.camera)
      // прогрев не удался — не ждём `LOADING.max`, летим сразу
      void this.prepare().catch(() => (this.prepared = true))
      evt("intro", "loading")
    }
    if (this.done) return this.after()
    if (phase.value !== "intro") return this.finish()
    if (this.tl) return
    // загрузочный экран: ждём модели и прогрев, но не меньше `LOADING.min` и не дольше `LOADING.max`
    const waited = Date.now() - this.startedAt
    if ((!this.prepared || waited < LOADING.min) && waited < LOADING.max) return
    if (loadStep.value < 1) evt("intro", "ready", "ms=" + waited, this.prepared ? "warm" : "timeout")
    loadStep.value = 1
    if (loading.value) return // фонарь зажгут касанием (`ui/start.ts`) — тогда пролог
    this.pose(0)
    this.tl = Timeline()
      .animate({ from: 0, to: 1, duration: DURATION, easing: "linear", onUpdate: (k: number) => this.pose(k * DURATION) })
      .call(DURATION, () => endIntro("end"))
      .play()
    evt("intro", "play", "ms=" + DURATION)
    bus.emit("intro", "dark")
  }

  /** Прогрев под загрузочным экраном: модели берега и пролога → шейдеры всех материалов (дождь, молния,
   *  вуаль, корабли, скалы, гавань, башня — смена этапа не компилирует их посреди ночи; материалы позже
   *  движок догревает фоном сам) → один рендер вне экрана (буферы и текстуры в GPU до первого кадра). */
  private async prepare(): Promise<void> {
    let n = 0
    await Promise.allSettled(this.loads.map((p) => p.finally(() => (loadStep.value = Math.max(loadStep.value, (0.5 * ++n) / this.loads.length)))))
    await this.scene.precompileShaders()
    loadStep.value = Math.max(loadStep.value, 0.8)
    console.log("[scene] shaders precompiled")
    await this.scene.warmRender()
    loadStep.value = Math.max(loadStep.value, 0.9)
    this.prepared = true
  }

  /** Такт пролога — один раз: лог и шина (звук). */
  private beat(name: "lamp" | "found" | "rock" | "gull" | "perch" | "enter", ms: number): void {
    if (this.beats.has(name)) return
    this.beats.add(name)
    evt("intro", name, "ms=" + Math.round(ms))
    // `rock` — только в лог: в типе шины (`core/events.ts`) такта нет
    if (name !== "perch" && name !== "rock") bus.emit("intro", name)
  }

  /** Глаз и взгляд камеры за кормой в `ms`: сначала общий план снаружи (`OPEN`), потом за кормой
   *  (`DECK`); качается с волной под лодкой (вполовину — не укачивает). */
  private deck(ms: number): { at: V3; look: V3; fov: number } {
    // ролик: камера в рубке — глаз и взгляд привязаны к лодке (качаются с ней)
    if (this.bridge) {
      const e = this.bridge.eye.worldPosition
      const g = this.bridge.gaze.worldPosition
      const o = this.bridge.out.worldPosition
      // выход: сначала вперёд сквозь стекло, потом вверх над носом (под верхним брусом окна не задевает)
      const kz = smooth(HELM.exit.z[0], HELM.exit.z[1], ms)
      const ky = smooth(HELM.exit.y[0], HELM.exit.y[1], ms)
      return { at: [lerp(e.x, o.x, kz), lerp(e.y, o.y, ky), lerp(e.z, o.z, kz)], look: [g.x, g.y, g.z], fov: ROOM.fov }
    }
    const b = boatAt(ms)
    const h = camHeadingAt(ms)
    waveAt(b[0], b[2], waveTime(), weather.value.wind, wp)
    const o = 1 - smooth(OPEN.hold, OPEN.until, ms)
    const k = (m: number): number => lerp(1, m, o)
    const y = wp.y * 0.5
    const at = onBoat(b[0], b[2], h, -DECK.back * k(OPEN.back), DECK.side * k(OPEN.side), DECK.up * k(OPEN.up) + y)
    const look = onBoat(b[0], b[2], h, lerp(DECK.look, OPEN.look, o), 0, lerp(DECK.lookUp, OPEN.lookUp, o) + y + wp.pitch * 3)
    return { at, look, fov: lerp(DECK.fov, OPEN.fov, o) }
  }

  /** Камера на палубе в `ms` (до взлёта чайки и как начало погони): за кормой; луч на скале —
   *  присматривается к ней (взгляд к скале, fov уже); к взлёту чайки чуть поднимает взгляд к ней. */
  private deckView(ms: number): { at: V3; look: V3; fov: number } {
    const d = this.deck(ms)
    const onRock = onRockAt(ms)
    // из рубки к скале — меньше (иначе в кадр лезет стойка окна) и уже не к ней на выходе
    const exit = this.bridge ? smooth(HELM.exit.z[0], HELM.exit.z[1], ms) : 0
    const rk = (this.bridge ? HELM.look * (1 - exit) : ROCK_BEAT.look) * onRock
    const r: V3 = [ROCK.at[0], 1.4, ROCK.at[2]]
    const dl: V3 = [lerp(d.look[0], r[0], rk), lerp(d.look[1], r[1], rk), lerp(d.look[2], r[2], rk)]
    const up = smooth(BEAT.gull - 1100, BEAT.gull, ms) * 0.35
    const m = ROCK_TOP
    const zoom = this.bridge ? HELM.zoom * (1 - exit) : ROCK_BEAT.zoom
    return { at: d.at, look: [lerp(dl[0], m[0], up), lerp(dl[1], m[1], up), lerp(dl[2], m[2], up)], fov: d.fov - zoom * onRock }
  }

  /** Чайка сидит на макушке скалы в `ms`, к камере боком; вертит головой (поворачивается всем телом),
   *  когда луч нашёл скалу (`BEAT.rock`), встряхивается; в луче — светлая. */
  private rockGull(ms: number, lit: boolean): void {
    const g = this.gull
    const t = ms / 1000
    g.node.position = ROCK_TOP
    g.node.scale = GULL_SCALE.rock
    const look = 25 * Math.sin(t * 0.9) * smooth(0.4, 1, Math.abs(Math.sin(t * 0.45)))
    const toLamp = deg(Math.atan2(LAMP.x - ROCK_TOP[0], LAMP.z - ROCK_TOP[2]))
    // вертит головой рывками, тело поворачивается за ней лишь чуть
    const [hp, hy] = glance(t, 1.3, 45)
    g.node.eulerAngles = [0, toLamp - 110 + look * 0.4, 0]
    g.head.eulerAngles = [hp, hy + look * 0.6, 0]
    const shake = Math.max(0, 1 - Math.abs(ms - BEAT.rock - 450) / 250)
    g.paint(lit)
    heroFold(g, t, shake)
  }

  /** Всё пролога на `ms`: лодка, луч, скала, чайка, камера, свет. */
  private pose(ms: number): void {
    if (this.done) return
    const cam = this.scene.camera

    // лодка на пути, качается с волной
    const b = boatAt(ms)
    const h = headingAt(ms)
    waveAt(b[0], b[2], waveTime(), weather.value.wind, wp)
    this.swayAt(ms)
    const t = this.sway
    this.boat.position = [b[0], wp.y + t.dy, b[2]]
    this.boat.eulerAngles = [deg(wp.pitch + t.pitch), deg(h + t.yaw), deg(wp.roll + t.roll)]

    // камера: палуба → за чайкой к фонарю → (под светом) план ночи
    const inside = ms >= FLASH.swap
    let at: V3
    const onRock = inside ? 0 : onRockAt(ms)
    if (inside) {
      cam.position = CAMERA.at
      cam.lookAt(CAMERA.lookAt)
      setFov(cam, CAMERA.fov + SETTLE.fov * (1 - smooth(FLASH.swap, DURATION, ms)))
      at = CAMERA.at
    } else if (ms < FLY.from) {
      // на палубе; луч на скале — присматривается к ней и к чайке на ней
      const d = this.deckView(ms)
      cam.position = d.at
      cam.lookAt(d.look)
      setFov(cam, d.fov)
      at = d.at
    } else at = this.chase(ms, cam)

    // луч: тёмный → фонарь занимается → ищет → на палубе → на скале → ведёт лодку → в глаза камере → к
    // пятну ночи
    const power = inside ? 1 : powerAt(ms)
    let sx: number
    let sz: number
    if (inside) {
      sx = spot.value.x
      sz = spot.value.z
    } else if (ms < BEAT.found) {
      const keys: V3[] = [...SWEEP, boatAt(BEAT.found + LEAD.from)]
      const p = along((i) => keys[i], keys.length, clamp01((ms - BEAT.lamp) / (BEAT.found - BEAT.lamp)))
      sx = p[0]
      sz = p[2]
    } else {
      const lead = lerp(LEAD.from, LEAD.lead, smooth(BEAT.found, BEAT.found + LEAD.leadIn, ms))
      const p = boatAt(ms + lead)
      // на скале: пятно чуть гуляет — луч держит рука, а не штатив
      const t = ms / 1000
      const S = ROCK_BEAT.sway
      sx = lerp(p[0], ROCK.at[0] + S * Math.sin(t * 1.3), onRock)
      sz = lerp(p[2], ROCK.at[2] + S * 0.6 * Math.sin(t * 0.9 + 1), onRock)
    }
    // в глаза: пятно — на продолжении линии «фонарь → камера» за её спиной
    this.blind = inside ? 0 : smooth(BLIND.at[0], BLIND.at[1], ms)
    if (this.blind > 0) {
      const t = Math.min(BLIND.far, LAMP.y / Math.max(0.5, LAMP.y - at[1]))
      sx = lerp(sx, LAMP.x + (at[0] - LAMP.x) * t, this.blind)
      sz = lerp(sz, LAMP.z + (at[2] - LAMP.z) * t, this.blind)
    }
    beamOverride.x = sx
    beamOverride.z = sz
    beamOverride.power = power
    if (this.bridge) this.helm(ms, power, Math.hypot(sx - b[0], sz - b[2]))
    if (ms >= BEAT.lamp) this.beat("lamp", ms)
    if (ms >= BEAT.found) {
      this.beat("found", ms)
      this.lantern.material.color = BOAT_LOOK.lanternLit
    }
    if (ms >= BEAT.rock) this.beat("rock", ms)

    // скала по курсу: стоит в тумане, в пятне светлеет и проступает (туман редеет — `fogPose`)
    const near = Math.hypot(sx - ROCK.at[0], sz - ROCK.at[2])
    const rv = power * (1 - smooth(ROCK.reveal * 0.6, ROCK.reveal, near))
    // скала всегда на месте — вне луча её прячут темнота (тёмный мокрый камень) и клубы тумана, в пятне
    // на неё ложится свет; не включается и не выключается
    this.rock.visible = !inside
    const q = Math.round(rv * 24)
    if (q !== this.stoneQ) {
      this.stoneQ = q
      this.stone.color = hex(ROCK_LOOK.dark.map((d, i) => lerp(d, ROCK_LOOK.lit[i], q / 24)))
    }
    this.foam.visible = rv > 0.02
    if (this.foam.visible) this.foam.material.color = "#eaf2ff" + Math.round(200 * rv).toString(16).padStart(2, "0")
    this.fogPose(ms, power * (1 - smooth(3, FOG.reach, near)), rv, cam, inside)
    if (this.mist) {
      // скалы залива (`bay.ts`) строятся после `Intro` — дымку к ним вешаем на первом кадре
      if (!this.mistBay && bayRocks.length) {
        this.mistBay = true
        bayRocks.forEach((k, i) => this.mist?.add([k.x, 0, k.z], k.r, null, () => revealRock(i, 0.3)))
      }
      this.mist.pose(ms, sx, sz, power, cam.position, !inside)
    }

    // чайка: на скале → вспорхнула в луче → летит к фонарю, заслоняет его и отваливает → (за светом) на поручне
    this.poseGull(ms, inside, rv > 0.45)

    this.boatHalo(ms, cam)
    this.shore.follow(at, inside)
    if (inside) this.beat("enter", ms)

    // огонь маяка снаружи
    this.lampGlow(ms, power, cam, inside)
    this.farLights(ms, cam, inside)
    this.light(Math.max(flashAt(ms), foundAt(ms)), cam)
  }

  /** Рубка в ролике на `ms`: штурвал идёт чуть раньше лодки (рулевой перекладывает, лодка отвечает) — угол
   *  по скорости поворота курса через `HELM.ahead` мс; капли на стекле теплеют, когда пятно у лодки ближе
   *  `HELM.near` м и когда луч бьёт в рубку (`FOUND`). */
  private helm(ms: number, power: number, spotDist: number): void {
    const B = this.bridge
    if (!B) return
    const t = ms + HELM.ahead
    let dh = headingAt(t + 250) - headingAt(t - 250)
    while (dh > Math.PI) dh -= 2 * Math.PI
    while (dh < -Math.PI) dh += 2 * Math.PI
    B.turn(-(dh / 0.5) * ROOM.wheel.spin + HELM.wobble * Math.sin(ms / 900))
    B.sway(ms)
    B.glow(power * (1 - smooth(HELM.near[0], HELM.near[1], spotDist)) + foundAt(ms) * 30)
  }

  /** Камера за чайкой в `ms` (`FLY`): от кормы догоняет, идёт позади на линии «чайка → фонарь», к `center`
   *  встаёт точно за ней (чайка заслоняет огонь), с `peel` летит дальше к фонарю сама. Возвращает глаз. */
  private chase(ms: number, cam: Camera): V3 {
    const k = this.gullK(ms)
    const g = this.gullAt(k)
    let a = g
    // отвал: камера сходит с пути чайки на прямую к фонарю не в кадр, а за `FLY.blend` мс — без
    // излома траектории и скачка скорости
    const pl = smooth(FLY.peel - FLY.blend, FLY.peel + FLY.blend, ms)
    if (pl > 0) {
      const p = this.gullAt(this.gullK(FLY.peel))
      const l = Math.hypot(LAMP.x - p[0], LAMP.y - p[1], LAMP.z - p[2]) || 1
      const s = (FLY.speed * (ms - FLY.peel)) / 1000
      const line: V3 = [p[0] + ((LAMP.x - p[0]) / l) * s, p[1] + ((LAMP.y - p[1]) / l) * s, p[2] + ((LAMP.z - p[2]) / l) * s]
      a = [lerp(g[0], line[0], pl), lerp(g[1], line[1], pl), lerp(g[2], line[2], pl)]
    }
    const dx = LAMP.x - a[0]
    const dy = LAMP.y - a[1]
    const dz = LAMP.z - a[2]
    const l = Math.hypot(dx, dy, dz) || 1
    const hl = Math.hypot(dx, dz) || 1
    const c = 1 - smooth(FLY.center[0], FLY.center[1], ms)
    const chase: V3 = [
      a[0] - (dx / l) * FLY.back + (dz / hl) * FLY.side * c,
      a[1] - (dy / l) * FLY.back + FLY.up * c,
      a[2] - (dz / l) * FLY.back - (dx / hl) * FLY.side * c,
    ]
    const deck = this.deckView(ms)
    const join = smooth(FLY.from, FLY.from + FLY.join, ms)
    const at: V3 = [lerp(deck.at[0], chase[0], join), lerp(deck.at[1], chase[1], join), lerp(deck.at[2], chase[2], join)]
    // смотрит: с палубы — на чайку на скале, потом на фонарь (чайка перед ним). Поворачивает направление
    // взгляда, а не точку: смесь дальней точки палубы и близкой чайки давала рывок (~145°/с), пока глаз
    // догонял чайку. Цель — как её видно с места за чайкой (`chase`): к концу догона это и есть взгляд.
    // С чайки на фонарь — тоже поворотом направления: точка, уезжающая от близкой чайки к дальнему
    // фонарю, проворачивала взгляд почти весь в первые кадры.
    const toLamp = smooth(FLY.center[0], FLY.peel, ms)
    const lk = smooth(FLY.from, FLY.from + FLY.join, ms)
    const unit = (v: V3): V3 => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1
      return [v[0] / l, v[1] / l, v[2] / l]
    }
    const mix = (a: V3, b: V3, t: number): V3 => unit([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)])
    const d0 = unit([deck.look[0] - deck.at[0], deck.look[1] - deck.at[1], deck.look[2] - deck.at[2]])
    const toGull = unit([g[0] - chase[0], g[1] - chase[1], g[2] - chase[2]])
    const toFire = unit([LAMP.x - chase[0], LAMP.y - chase[1], LAMP.z - chase[2]])
    const dir = mix(d0, mix(toGull, toFire, toLamp), lk)
    cam.position = at
    cam.lookAt([at[0] + dir[0] * 10, at[1] + dir[1] * 10, at[2] + dir[2] * 10])
    setFov(cam, lerp(deck.fov, lerp(FLY.fov[0], FLY.fov[1], smooth(FLY.from, FLASH.swap, ms)), join))
    return at
  }

  /** Доля пути чайки в `ms`: разгон со взлёта (первые 20 %), дальше ровный ход — к входу не тормозит. */
  private gullK(ms: number): number {
    const u = clamp01((ms - BEAT.gull) / (BEAT.perch - BEAT.gull))
    return u < 0.2 ? (u * u) / 0.4 : (u - 0.1) / 0.9
  }

  /** Точка пути чайки при доле `k`. */
  private gullAt(k: number): V3 {
    return along((i) => this.gullPath[i], this.gullPath.length, k)
  }

  /** Чайка в `ms` пролога; `inside` — уже вошли в комнату (она на поручне); `lit` — скала в луче. */
  private poseGull(ms: number, inside: boolean, lit: boolean): void {
    const g = this.gull
    if (ms < BEAT.gull) {
      // сидит на скале — всегда, как и скала; в луче — светлая, вне его — тёмная в тумане
      this.gull.node.visible = this.rock.visible
      this.rockGull(ms, lit)
      return
    }
    this.beat("gull", ms)
    g.node.visible = true
    heldPerch.on = true
    if (inside) {
      this.beat("perch", ms)
      this.sitPerch(ms / 1000)
      return
    }
    const since = ms - BEAT.gull
    const k = this.gullK(ms)
    const p = this.gullAt(k)
    const q = this.gullAt(Math.min(1, k + 0.01))
    g.node.scale = lerp(GULL_SCALE.rock, GULL_SCALE.fly, smooth(0, GULL_SCALE.shrink, since))
    g.paint(since < TAKEOFF.litFor)
    // взлёт: присела и толкнулась, крылья раскрываются из сложенных
    const open = smooth(TAKEOFF.crouch * 0.5, TAKEOFF.crouch + TAKEOFF.open, since)
    const crouch = since < TAKEOFF.crouch ? Math.sin(Math.PI * clamp01(since / TAKEOFF.crouch)) : 0
    const yaw = Math.atan2(q[0] - p[0], q[2] - p[2])
    const climb = deg(Math.atan2(q[1] - p[1], Math.hypot(q[0] - p[0], q[2] - p[2]) || 1))
    // крен в поворот: по изменению курса впереди
    const r = this.gullAt(Math.min(1, k + 0.05))
    let turn = Math.atan2(r[0] - q[0], r[2] - q[2]) - yaw
    while (turn > Math.PI) turn -= 2 * Math.PI
    while (turn < -Math.PI) turn += 2 * Math.PI
    const bank = Math.max(-40, Math.min(40, -deg(turn) * 3))
    // взмахи: на взлёте часто и широко, потом ровно; фаза копится — частота меняется без рывка
    const go = 1 - smooth(TAKEOFF.cruise[0], TAKEOFF.cruise[1], since)
    const dt = Math.max(0, Math.min(50, ms - this.flapMs))
    this.flapMs = ms
    this.flapAt += (dt / 1000) * lerp(TAKEOFF.flap, TAKEOFF.takeoffFlap, go)
    const G = TAKEOFF.glide
    const glide = 0.85 * smooth(G[0], G[1], since) * (1 - smooth(G[2], G[3], since))
    const lift = heroFlap(g, this.flapAt, lerp(TAKEOFF.amp, TAKEOFF.takeoffAmp, go), glide, 1 - open)
    g.node.position = [p[0], p[1] - 0.12 * crouch + 0.05 * lift, p[2]]
    g.node.eulerAngles = [-climb * 0.7 - 10 * crouch - 4 * lift, deg(yaw), bank]
    // голова в полёте держит горизонт: против крена и тангажа тела
    g.head.eulerAngles = [climb * 0.4 + 4 * lift, 0, -bank * 0.6]
  }
  /** Чайка сидит на поручне галереи (как в `gulls.ts`): к заливу боком, чуть покачивается. */
  private sitPerch(t: number): void {
    const g = this.gull
    const s = PERCH.spots[PERCH_SPOT]
    g.node.position = [s.x, PERCH.y, s.z]
    g.node.scale = GULLS.perchScale
    g.node.eulerAngles = [2 * Math.sin(t * 1.7), s.yaw + 6 * Math.sin(t * 0.4), 0]
    // оглядывается рывками: на залив, на огонь, через плечо
    const [hp, hy] = glance(t, 2.1)
    g.head.eulerAngles = [hp, hy, 0]
    g.paint(false)
    heroFold(g, t)
  }

  /** Туман у скалы: клубы лицом к камере — передние между скалой и камерой, задние за ней. `glow` 0…1 —
   *  луч в тумане (теплеет), `rv` — скала в пятне (передние редеют, задние гуще — светятся за скалой).
   *  Камера вплотную или в комнате — туман гаснет. */
  private fogPose(ms: number, glow: number, rv: number, cam: Camera, inside: boolean): void {
    const p = cam.position
    const cx = p.x - ROCK.at[0]
    const cz = p.z - ROCK.at[2]
    const cd = Math.hypot(cx, cz) || 1
    const fx = cx / cd
    const fz = cz / cd
    const fade = inside ? 0 : smooth(FOG.near[0], FOG.near[1], Math.hypot(cx, p.y - 1.5, cz))
    const t = ms / 1000
    const col = hex(FOG.night.map((c, i) => lerp(c, FOG.lit[i], 0.85 * glow)))
    FOG.puffs.forEach(([toCam, side, y, size, a0], i) => {
      const m = this.fog[i]
      const front = toCam > 0
      const k = front ? lerp(1, FOG.thin, rv) : lerp(1, FOG.back, glow)
      const a = Math.round(255 * clamp01(a0 * k * fade))
      const on = a > 1
      if (m.visible !== on) m.visible = on
      if (!on) return
      const d = FOG.drift * Math.sin((t / FOG.period) * Math.PI * 2 + i * 1.9)
      const sd = side + d
      m.position = [ROCK.at[0] + fx * toCam + fz * sd, y + 0.15 * Math.sin(t * 0.5 + i), ROCK.at[2] + fz * toCam - fx * sd]
      m.scale = [size, size * 0.62, 1]
      m.lookAt([p.x, p.y, p.z], "z")
      const q = a * 256 + Math.round(glow * 40)
      if (q !== this.fogQ[i]) {
        this.fogQ[i] = q
        m.material.color = col + a.toString(16).padStart(2, "0")
      }
    })
  }

  /** Качка лодки пролога в `ms` (`SWAY`) — в `this.sway`: её ведёт `pose`, огонь на мачте — за ней. */
  private swayAt(ms: number): void {
    const w = (ms / 1000) * SWAY.rate
    const turn = wrapPi(headingAt(ms + 200) - headingAt(ms - 200)) / 0.4
    const s = this.sway
    s.roll = SWAY.roll * Math.sin(w) + Math.max(-SWAY.heelMax, Math.min(SWAY.heelMax, SWAY.heel * turn))
    s.pitch = SWAY.pitch * Math.sin(w * 0.73 + 1.7)
    s.yaw = SWAY.yaw * Math.sin(w * 0.51 + 0.4)
    s.dy = SWAY.bob * Math.sin(w * 1.21 + 0.6)
  }

  /** Ореол огня на мачте лодки: лицом к камере; до луча тусклее, когда луч нашёл лодку — ярче. */
  private boatHalo(ms: number, cam: Camera): void {
    const b = boatAt(ms)
    const s = BOAT_LOOK.size
    // огонь на мачте качается с лодкой: крен уводит его вбок, дифферент — вперёд-назад
    const t = this.sway
    const H = MAST_LAMP[1] * s
    const m = onBoat(b[0], b[2], headingAt(ms) + t.yaw, MAST_LAMP[2] * s + H * Math.sin(wp.pitch + t.pitch),
      H * Math.sin(wp.roll + t.roll), H * Math.cos(wp.roll + t.roll) + wp.y + t.dy)
    const p = cam.position
    const a = Math.round((ms >= BEAT.found ? BOAT_HALO.lit : BOAT_HALO.dim) * 255)
    const on = this.boat.visible
    if (this.halo.visible !== on) this.halo.visible = on
    if (!on) return
    this.halo.position = m
    this.halo.scale = [BOAT_HALO.size, BOAT_HALO.size, 1]
    this.halo.lookAt([p.x, p.y, p.z], "z")
    if (a !== this.haloQ) {
      this.haloQ = a
      this.halo.material.color = hex(BOAT_HALO.color) + a.toString(16).padStart(2, "0")
    }
  }

  /** Ореол огня маяка снаружи: тёмный до `BEAT.lamp`, вспыхивает и оседает; лицом к камере, мельче вблизи. */
  private lampGlow(ms: number, power: number, cam: Camera, inside: boolean): void {
    const burst = 1 + (LAMP_GLOW.burst - 1) * (1 - smooth(BEAT.lamp + 200, BEAT.lamp + LAMP_GLOW.burstFor, ms)) * power
    const a = Math.round(clamp01(power * (0.85 + 0.15 * this.blind)) * 255)
    const on = a > 0 && !inside
    if (this.glow.visible !== on) this.glow.visible = on
    if (!on) return
    const p = cam.position
    const d = Math.hypot(p.x - LAMP.x, p.y - LAMP.y, p.z - LAMP.z)
    // луч в глаза — огонь разгорается во весь кадр
    const size = Math.max(LAMP_GLOW.min, (LAMP_GLOW.size * Math.min(1, d / LAMP_GLOW.far))) * burst * (1 + BLIND.glow * this.blind * this.blind)
    // ореол чуть впереди фонаря к камере: вблизи его иначе закрывают рама и стекло комнаты — огонь
    // темнел силуэтом посреди засвеченного кадра
    const off = Math.min(LAMP_GLOW.ahead, d * 0.3) / (d || 1)
    this.glow.position = [LAMP.x + (p.x - LAMP.x) * off, LAMP.y + (p.y - LAMP.y) * off, LAMP.z + (p.z - LAMP.z) * off]
    this.glow.scale = [size, size, 1]
    this.glow.lookAt([p.x, p.y, p.z], "z")
    if (a !== this.glowQ) {
      this.glowQ = a
      this.glow.material.color = hex(LAMP_GLOW.color) + a.toString(16).padStart(2, "0")
    }
  }

  /** У горизонта: кораблики идут своим курсом и качаются, ореол маяка-соседа лицом к камере, вспыхивает
   *  раз в `period` с; в комнате всё скрыто. */
  private farLights(ms: number, cam: Camera, inside: boolean): void {
    if (this.far.visible === inside) this.far.visible = !inside
    if (inside) return
    const p = cam.position
    this.beaconHalo.lookAt([p.x, p.y, p.z], "z")
    const s = ms / 1000
    const R = FAR_LIGHTS.rock
    FAR_LIGHTS.boats.forEach(([x, z, , , v], i) => {
      const b = this.farBoats[i]
      b.position = [x + v * s, 0, z]
      b.eulerAngles = [R.deg * Math.sin((s / R.period) * Math.PI * 2 + i * 1.7), v > 0 ? 0 : 180, 0]
    })
    const B = FAR_LIGHTS.beacon
    const ph = ((ms / 1000 / B.period) % 1) - 0.5
    const pulse = Math.exp(-((ph / B.pulse) ** 2))
    const q = Math.round(pulse * 20)
    if (q === this.beaconQ) return
    this.beaconQ = q
    const k = 0.15 + 0.85 * (q / 20)
    const g = lerp(B.halo[0], B.halo[1], q / 20)
    this.beaconHalo.scale = [g, g, 1]
    this.beaconHalo.material.color = "#ffe2a8" + Math.round(255 * (0.35 + 0.5 * k)).toString(16).padStart(2, "0")
    // `set('emissive')` — линейный цвет (как `horizon.ts` `linear`)
    const w = FAR_LIGHTS.warm
    const peak = Math.max(...w)
    this.beaconCore.material.set("emissive", w.map((c) => peak * Math.pow(c / peak, 2.2) * k))
  }

  /** Свет кадра силой `a` 0…1 — квад в 0,3 м перед камерой; цвет перекрашиваем, только когда альфа сменилась. */
  private light(a: number, cam: Camera): void {
    const q = Math.round(a * FLASH.peak * 255)
    const on = q > 0
    if (this.flash.visible !== on) this.flash.visible = on
    if (!on) return
    const p = cam.position
    const f = cam.forward
    this.flash.position = [p.x + f.x * 0.3, p.y + f.y * 0.3, p.z + f.z * 0.3]
    this.flash.lookAt([p.x, p.y, p.z], "z")
    if (q !== this.flashQ) {
      this.flashQ = q
      this.flash.material.color = hex(FLASH.color) + q.toString(16).padStart(2, "0")
    }
  }

  /** Пролог кончился или пропущен: камера ровно на плане ночи, берег убран, луч снова от ввода; лодка
   *  и чайка — как на стыке (лодка на пути в конце пролога, чайка на поручне). */
  private finish(): void {
    this.done = true
    loading.value = false
    this.tl?.cancel()
    const cam = this.scene.camera
    cam.position = CAMERA.at
    cam.lookAt(CAMERA.lookAt)
    setFov(cam, CAMERA.fov)
    this.shore.show(false)
    this.flash.visible = false
    this.glow.visible = false
    this.far.visible = false
    this.halo.visible = false
    if (this.bridge) {
      this.bridge.node.visible = false
      this.bridge.sway(-1)
    }
    if (this.mist) this.mist.node.visible = false
    this.rock.visible = false
    this.foam.visible = false
    for (const m of this.fog) m.visible = false
    beamOverride.on = false
    this.lantern.material.color = BOAT_LOOK.lanternLit
    // лодка дальше идёт в гавань сама
    const b = boatAt(DURATION)
    this.sail = { x: b[0], z: b[2], h: headingAt(DURATION), on: true, t: 0, inside: false, from: 1, moored: false, lamp: -1 }
    // чайка — на поручне
    heldPerch.on = true
    this.gull.node.visible = true
    this.perch = { on: true, leave: 0, t: 0 }
    this.sitPerch(0)
  }

  /** Ход лодки после пролога: к воротам, у ворот — к `HERO_BERTH`, сбавляя ход и разворачиваясь носом к
   *  пирсу (курс 0); на месте — качка на швартовах, фонарь тёплый, утром гаснет. */
  private sailStep(dt: number): void {
    const s = this.sail
    s.t += dt
    const B = HERO_BERTH
    if (!s.inside && Math.hypot(s.x - GATE.x, s.z - GATE.z) < GATE_RADIUS) {
      s.inside = true
      s.from = Math.max(0.5, Math.hypot(B.x - s.x, B.z - s.z))
    }
    const tx = s.inside ? B.x : GATE.x
    const tz = s.inside ? B.z : GATE.z
    const d = Math.hypot(tx - s.x, tz - s.z)
    // у места — носом к пирсу, издали — к цели
    const near = s.inside ? clamp01(1 - (d - 0.5) / 2) : 0
    const turn = (SAIL.turn * Math.PI / 180) * dt
    s.h += Math.max(-turn, Math.min(turn, wrapPi(Math.atan2(tx - s.x, tz - s.z) * (1 - near) - s.h)))
    if (!s.moored) {
      const v = s.inside ? Math.min(d / Math.max(dt, 1e-3), SAIL.harbor * Math.min(1, d / 3 + 0.15)) : SAIL.speed
      // последние метры — прямо к точке: курс уже выровнен, не кружит
      const ax = near > 0.5 ? (tx - s.x) / Math.max(d, 1e-6) : Math.sin(s.h)
      const az = near > 0.5 ? (tz - s.z) / Math.max(d, 1e-6) : Math.cos(s.h)
      s.x += ax * v * dt
      s.z += az * v * dt
      if (s.inside && d < 0.15) {
        s.moored = true
        evt("intro", "boat", "harbor")
      }
    }
    // сжимается к размеру у причала за первые `GATE_RADIUS` м от ворот к месту — как лодки ночи
    const inK = s.inside ? clamp01((s.from - Math.hypot(B.x - s.x, B.z - s.z)) / Math.min(s.from, GATE_RADIUS)) : 0
    waveAt(s.x, s.z, waveTime(), weather.value.wind, wp)
    const M = BOAT_LOOK.moored
    const w = s.t * M.rate
    const roll = deg(wp.roll) + inK * M.roll * Math.sin(w)
    const pitch = deg(wp.pitch) + inK * M.pitch * Math.sin(w * 0.73 + 1.7)
    this.boat.position = [s.x, wp.y + inK * M.bob * Math.sin(w * 1.21 + 0.6), s.z]
    this.boat.eulerAngles = [pitch, deg(s.h), roll]
    this.boat.scale = BOAT_LOOK.size + (B.size - BOAT_LOOK.size) * inK
    heroAt.on = s.inside
    heroAt.x = s.x
    heroAt.z = s.z
    // фонарь на мачте: в гавани тёплый, как у стоящих; утром погашен
    const lamp = daylight.value ? 0 : s.inside ? 2 : 1
    if (lamp !== s.lamp) {
      s.lamp = lamp
      this.lantern.visible = lamp > 0
      if (lamp > 0) this.lantern.material.color = lamp === 2 ? BOAT_LOOK.lanternDock : BOAT_LOOK.lanternLit
    }
  }

  /** После пролога: лодка идёт к воротам, за ними — к своему месту у пирса и стоит там всю ночь (и на
   *  повторах); чайка сидит, на старте ночи улетает. */
  private after(): void {
    // ролик (#103): камера ролика снаружи (F8) — берег, остров и башня видны, как в прологе
    this.shore.outside(VIDEO.outside)
    // камера осмотра после `camera off` остаётся, где кончился пролёт, а игра камеру больше не ставит —
    // на F8 off возвращаем план ночи из фонарной комнаты
    if (this.wasOutside && !VIDEO.outside) {
      const cam = this.scene.camera
      cam.position = CAMERA.at
      cam.lookAt(CAMERA.lookAt)
      setFov(cam, CAMERA.fov)
    }
    this.wasOutside = VIDEO.outside
    const dt = Time.dt
    if (this.sail.on) this.sailStep(dt)
    const p = this.perch
    if (!p.on) return
    p.t += dt
    if (p.leave === 0) return this.sitPerch(p.t)
    // улетает: вверх и влево, к стайке над заливом, потом скрыта
    p.leave += dt
    const u = clamp01(p.leave / PERCHED.leave)
    const st = PERCH.spots[PERCH_SPOT]
    const g = this.gull
    g.node.position = [st.x - 14 * u * u, PERCH.y + 2.5 * u + 9 * u * u, st.z - 20 * u * u]
    g.node.scale = lerp(GULLS.perchScale, GULLS.span / 3, smooth(0, 0.6, u))
    g.node.eulerAngles = [-14, 200, 0]
    g.head.eulerAngles = [10, 0, 0]
    heroFlap(g, p.t * TAKEOFF.takeoffFlap, TAKEOFF.amp)
    if (u >= 1) {
      p.on = false
      g.node.visible = false
      heldPerch.on = false
    }
  }
}
