// Вступление (#66, пролог — #125) на `phase` = `intro` → `start`: ~14 с без слов объясняют игру — сначала
// мы корабль, которого спасает маяк, потом становимся маяком.
//   0–4 с   темнота: общий план снаружи — лодка с огоньком на мачте и чайкой на топе, впереди тёмный маяк;
//           камера съезжает за корму (лодка целиком внизу кадра — «это мы»);
//   4–7 с   луч ищет: фонарь вспыхивает, луч скользит по воде, проходит мимо и возвращается;
//   7–10 с  нас нашли: луч ложится на палубу (кадр теплеет), по курсу из тумана проступает скала, лодка
//           отворачивает за пятном — луч ведёт её к огням гавани;
//   10–14 с чайка (сидит на мачте с первого кадра) вспархивает в луче, камера летит за ней к маяку сверху-
//           сбоку (видны взмахи), чайка садится на поручень
//           галереи, камера входит сквозь свет фонаря (`FLASH`) в фонарную комнату — план ночи `CAMERA`.
// Стык: на плане внизу огонёк нашей лодки идёт в гавань, чайка сидит на поручне, на экране старт.
// Ведёт всё одно значение `Timeline` 0…1 (`tl.animate`) — такие треки играют на всех хостах, в headless
// тоже: пролог кадр в кадр. Позы — функции времени пролога `ms` (лодка, пятно, чайка, камера — сплайны).
// Луч до старта на игру не влияет: пролог светит им сам (`beamOverride`), `spot` не трогает.
// До пролога — загрузочный экран (`loading`, `ui/start.ts`): камера стоит, пока грузятся модели берега и
// пролога и греются шейдеры, иначе проезд подлагивал на компиляции и выгрузке в GPU (#130).
// Касание пропускает (`ui/start.ts` → `endIntro("skip")`): камера встаёт на план, лодка и чайка — как на стыке.
// На повторе («Ещё ночь») `phase` из `dawn` сразу уходит в `night` — пролога нет.
import { LAMP } from "../core/controls"
import { bus, evt } from "../core/events"
import { endIntro } from "../core/night"
import { loadStep, loading, phase, spot, weather } from "../core/state"
import { waveAt, type WavePoint } from "../core/wave"
import { GATE, foamTexture, kit, modelParts } from "./bay"
import { beamOverride } from "./beam"
import { GULLS, flapWings, foldWings, gullMaterials, gullRig, heldPerch, type GullMats, type GullRig } from "./gulls"
import { BOAT_LOOK, boatHull } from "./ships"
import { along, shore, type Shore, type V3 } from "./shore"
import { waveTime } from "./weather"
import { CAMERA, PERCH, hex, setFov, showLantern } from "./world"

/** Длина пролога, мс. */
const DURATION = 14000

/** Загрузочный экран до пролога, мс: не короче `min` (не мелькает), не дольше `max` (слабый телефон
 *  или зависшая загрузка — играем как есть). */
const LOADING = { min: 700, max: 6000 }

/** Такты пролога, мс: фонарь вспыхнул, луч на палубе, чайка вспорхнула, чайка села. */
const BEAT = { lamp: 4000, found: 7000, gull: 10000, perch: 13000 }

/** Путь лодки — ключи через каждые 2 с пролога (0…14 с): идёт к маяку ~3 м/с, с 7 с отворачивает за
 *  пятном вправо (скала по курсу — `ROCK`) и правит к гавани. После пролога идёт сама к воротам. */
const BOAT_PATH: V3[] = [
  [-12, 0, -100], [-10.6, 0, -94], [-9.2, 0, -88], [-7.8, 0, -82],
  [-5.6, 0, -75.8], [-1.6, 0, -70.6], [3, 0, -65.6], [6.2, 0, -59.8],
]

/** Камера за кормой лодки (м от середины, в осях лодки: назад, вбок вправо, вверх): лодка целиком в
 *  нижней трети кадра, мачта с огнём и чайкой — над ней; смотрит вперёд на маяк, горизонт выше середины. */
const DECK = { back: 8.5, side: 2.2, up: 4.2, look: 40, lookUp: 5.5, fov: 50 }

/** Первый план — снаружи, шире и выше (`DECK` × это), смотрит на саму лодку (`look` м вперёд от неё);
 *  стоит `hold` мс, к `until` мс съезжает в `DECK`. */
const OPEN = { back: 2, side: 3.2, up: 2, look: 4, lookUp: 2.5, hold: 700, until: 3800, fov: 46 }

/** Мачта лодки пролога (модель до масштаба, нос — +z): топ, где сидит чайка, и фонарь чуть ниже — на
 *  самой мачте, а не над ней (у кораблей ночи огонь `BOAT_LOOK.lantern` висит выше — метка издалека). */
const MAST_TOP: V3 = [0, 2.68, 0.05]
const MAST_LAMP: V3 = [0, 2.12, 0.12]

/** Ореол огня на мачте лодки: размер, м; альфа тусклого (до луча) и зажжённого. */
const BOAT_HALO = { size: 1.5, dim: 0.4, lit: 0.7, color: [255, 190, 110] }

/** Скала по курсу лодки (прямо по ходу в 7 с, ~20 м): проступает, когда пятно ближе `reveal` м. */
const ROCK = { at: [-3.4, 0, -62.5] as V3, r: 1.8, reveal: 10 }

/** Скала вблизи — тёмный мокрый камень (#139): в пятне луча светлый лунный камень скал ночи пересвечен,
 *  поэтому база тёмная, проступая, только чуть светлеет (`dark` → `lit`); глянец мокрого (`roughness`)
 *  даёт блики луча на гранях, едва заметное свечение (`glow`) держит силуэт вне пятна. */
const ROCK_LOOK = { dark: [22, 28, 40], lit: [52, 62, 80], roughness: 0.42, glow: "#0c1018" }

/** Огни у горизонта по курсу пролога (#139): огни судов и соседнего маяка залива (`horizon.ts`) стоят за
 *  спиной камеры пролога — она смотрит с моря на маяк, — поэтому свои: тёплые и белые точки за островом
 *  (x, y, z, м; `warm` — тёплый) с ядром под bloom (`core` м, HDR-оттенок) и мягким ореолом (`halo` м,
 *  альфа); маяк-сосед — ореол, вспыхивающий раз в `period` с. Только снаружи, до входа в комнату. */
const FAR_LIGHTS = {
  ships: [
    [-240, 8, 420, 1], [-80, 10, 520, 0], [-50, 6, 500, 1], [150, 7, 400, 1], [290, 9, 480, 0],
  ] as [number, number, number, number][],
  core: 9,
  halo: 85,
  haloAlpha: 0.9,
  warm: [24, 11, 3] as V3,
  white: [18, 18.5, 20] as V3,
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

/** С 7 с пятно ведёт лодку: ложится на её путь на `lead` мс вперёд (с `from` мс, растёт за `leadIn` мс);
 *  с `release` мс за `releaseFor` мс уходит к пятну ночи (`spot`) — на плане луч стоит там, где его ждёт
 *  ввод. `from` — пятно сразу перед носом, не под камерой (#139): камера внутри конуса луча видела его
 *  дымку во весь кадр — ночь выцветала в серо-бежевую. */
const LEAD = { from: 2600, lead: 3200, leadIn: 1600, release: 12000, releaseFor: 1500 }

/** На какую точку поручня (`PERCH.spots`) садится чайка пролога: ближняя к середине — на плане ночи
 *  крайнюю закрывает стойка окна. */
const PERCH_SPOT = 1

/** Полёт чайки с топа мачты на поручень (10–13 с): ключи сплайна; первый — топ мачты в 10 с, последний — `PERCH`. */
const GULL_PATH = (mast: V3): V3[] => {
  const p = PERCH.spots[PERCH_SPOT]
  return [
    mast,
    [mast[0] - 0.3, mast[1] + 3, mast[2] + 8],
    [-2.6, 16.5, -36],
    [-3, 18.5, -13],
    [p.x, PERCH.y + 0.9, p.z - 2.4],
    [p.x, PERCH.y, p.z],
  ]
}

/** Камера за чайкой: из-за кормы (`from`) за `join` мс догоняет её и идёт следом — `back` м позади по ходу
 *  полёта, `up` м выше и `side` м вбок: чайка видна сверху на три четверти, крылья машут, а не «доска»
 *  с ребра; чайка села (`BEAT.perch`) — к `to` мс камера у стекла фонарной комнаты снаружи (`glass`),
 *  лицом к фонарю. Смотрит на чайку, к концу — на фонарь. */
const FLY = { from: BEAT.gull, join: 1100, back: 4.2, up: 2.2, side: 1.6, to: 13600, glass: [0, 14.6, -5.2] as V3, fov: [50, 56] }

/** Вход через свет фонаря, мс пролога: камера у стекла, кадр заливает тёплым светом (`rise`), под полным
 *  светом (`swap`) снаружи разом сменяется рамой комнаты и камера разворачивается на план ночи — свет
 *  гаснет (`fall`). Цвет — тёплый свет лампы. */
const FLASH = { rise: [13300, 13560], swap: 13620, fall: [13680, 13950], color: [255, 212, 140], peak: 1 }

/** Луч лёг на палубу: кадр на миг теплеет (доля света `FLASH`) — пик `peak`, держится `hold` до `gone` мс.
 *  Едва (#139): квад красит весь кадр, уже при 0,05 ночь выцветала в серо-бежевую — тёплое остаётся пятну
 *  луча и лодке, небо и дальняя вода синие. */
const FOUND = { peak: 0.015, hold: 0.005, at: [7000, 7250], dim: 8200, gone: 9600 }

/** Огонь маяка снаружи — светящийся ореол на фонаре (виден с моря), м: размер на расстоянии `far` и
 *  наименьший; вспыхивает на `BEAT.lamp` ярче (`burst`) и оседает. */
const LAMP_GLOW = { size: 11, far: 90, min: 1.2, burst: 1.6, burstFor: 900, color: [255, 226, 160] }

/** После пролога лодка сама идёт в гавань: ход, м/с; поворот, °/с; за воротами — уменьшается и прячется за молами за `sink` с. */
const SAIL = { speed: 3.4, turn: 30, sink: 1.6 }

/** Чайка на стыке сидит на поручне; на старте ночи улетает за `leave` с. */
const PERCHED = { leave: 3 }

/** Масштаб чайки пролога на мачте и в полёте (один — не «раздувается» на взлёте); к посадке — `GULLS.perchScale`. */
const MAST_GULL = 0.55

/** Взлёт чайки, мс от `BEAT.gull`: присела (`crouch`), крылья раскрываются за `open`; машет `flap` рад/с,
 *  парит — `glideFlap`. */
const TAKEOFF = { crouch: 180, open: 320, flap: 15, glideFlap: 8 }

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const deg = (r: number): number => (r * 180) / Math.PI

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

const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }

/** Пролог и проезд камеры на `phase` = `intro`; касание пропускает. Подключает `src/boot.ts` после `Clock`. */
export class Intro extends System<"intro"> {
  private tl: Animation | null = null
  private shore!: Shore
  private flash!: Mesh
  private flashQ = -1
  private glow!: Mesh
  private glowQ = -1
  private boat!: Node
  private lantern!: Mesh
  private rock!: Node
  private stone!: Material
  private stoneQ = -1
  private far!: Node
  private halos: Mesh[] = []
  private beaconCore!: Mesh
  private beaconHalo!: Mesh
  private beaconQ = -1
  private foam!: Mesh
  private gull!: GullRig
  private halo!: Mesh
  private haloQ = -1
  private flapAt = 0
  private flapMs = 0
  private gullMats!: GullMats
  private gullLit = false
  private gullPath: V3[] = []
  private beats = new Set<string>()
  private done = false
  private warmed = false
  private prepared = false
  private startedAt = 0
  private loads: Promise<unknown>[] = []
  /** После пролога: лодка идёт в гавань сама (x, z, курс, 1 → 0 за воротами), чайка на поручне. */
  private sail = { x: 0, z: 0, h: 0, sink: 1, on: false, t: 0 }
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

    // лодка пролога — модель пака в палитре кораблей ночи, тусклый огонь на мачте
    this.boat = new Node()
    this.boat.name = "intro-boat"
    this.lantern = Mesh.sphere({
      name: "intro-boat-lantern",
      radius: 0.07,
      position: MAST_LAMP,
      material: Material.unlit({ color: "#ffa955" }),
      castShadows: false,
    })
    this.boat.add(this.lantern)
    this.boat.scale = BOAT_LOOK.size
    // ореол огня на мачте: лодку видно в темноте с первого кадра
    this.halo = Mesh.plane({
      name: "intro-boat-halo",
      normal: [0, 0, 1],
      material: Material.unlit({ color: "#ffffff00", map: glowTexture(), transparent: true, depthWrite: false, doubleSided: true }),
      castShadows: false,
      receiveShadows: false,
    })
    const hull = boatHull()
    const boatLoad = Model.load(asset("../../assets/models/fishing_boat.glb"))
    kit(boatLoad).use((m) => {
      m.name = "intro-boat-body"
      m.castShadows = false
      for (const part of modelParts(m)) part.setMaterial(hull)
      this.boat.add(m)
    })

    // скала по курсу: видна, только пока на ней пятно (как ночью)
    this.rock = new Node()
    this.rock.name = "intro-rock"
    this.rock.position = ROCK.at
    this.rock.visible = false
    const stone = (this.stone = Material.lit({ color: hex(ROCK_LOOK.dark), roughness: ROCK_LOOK.roughness, emissive: ROCK_LOOK.glow }))
    const rockLoad = Model.load(asset("../../assets/models/rock_cluster.glb"))
    const rocks = kit(rockLoad)
    // загрузочный экран ждёт и модели пролога: `kit` подписан раньше — к этому моменту копии уже в сцене
    this.loads = [this.shore.ready, boatLoad, rockLoad]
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

    // чайка на топе мачты — та же, что над заливом (`gulls.ts`)
    this.gullMats = gullMaterials()
    this.gull = gullRig("intro-gull", this.gullMats)

    // огни у горизонта по курсу: ядро под bloom + ореол лицом к камере
    this.far = new Node()
    this.far.name = "intro-far-lights"
    const halo = glowTexture()
    const F = FAR_LIGHTS
    for (const [x, y, z, warm] of F.ships) {
      const core = Mesh.sphere({ name: "intro-far-light", radius: F.core / 2, widthSegments: 6, heightSegments: 4, position: [x, y, z], castShadows: false })
      core.material = Material.lit({ color: "#000000", emissive: warm ? F.warm : F.white })
      const h = Mesh.plane({
        name: "intro-far-halo",
        normal: [0, 0, 1],
        position: [x, y, z],
        scale: [F.halo, F.halo, 1],
        material: Material.unlit({ color: (warm ? "#ffc070" : "#e6ecff") + Math.round(255 * F.haloAlpha).toString(16), map: halo, transparent: true, depthWrite: false }),
        castShadows: false,
        receiveShadows: false,
      })
      this.far.add(core, h)
      this.halos.push(h)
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
    this.halos.push(this.beaconHalo)

    this.scene.add(this.boat, this.halo, this.rock, this.foam, this.gull.node, this.far, this.glow, this.flash)
    this.gullPath = GULL_PATH(this.mastWorld(BEAT.gull))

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
  private beat(name: "lamp" | "found" | "gull" | "perch" | "enter", ms: number): void {
    if (this.beats.has(name)) return
    this.beats.add(name)
    evt("intro", name, "ms=" + Math.round(ms))
    if (name !== "perch") bus.emit("intro", name)
  }

  /** Глаз и взгляд камеры за кормой в `ms`: сначала общий план снаружи (`OPEN`), потом за кормой
   *  (`DECK`); качается с волной под лодкой (вполовину — не укачивает). */
  private deck(ms: number): { at: V3; look: V3; fov: number } {
    const b = boatAt(ms)
    const h = headingAt(ms)
    waveAt(b[0], b[2], waveTime(), weather.value.wind, wp)
    const o = 1 - smooth(OPEN.hold, OPEN.until, ms)
    const k = (m: number): number => lerp(1, m, o)
    const y = wp.y * 0.5
    const at = onBoat(b[0], b[2], h, -DECK.back * k(OPEN.back), DECK.side * k(OPEN.side), DECK.up * k(OPEN.up) + y)
    const look = onBoat(b[0], b[2], h, lerp(DECK.look, OPEN.look, o), 0, lerp(DECK.lookUp, OPEN.lookUp, o) + y + wp.pitch * 3)
    return { at, look, fov: lerp(DECK.fov, OPEN.fov, o) }
  }

  /** Топ мачты лодки в мире в `ms` — там сидит чайка до взлёта. */
  private mastWorld(ms: number): V3 {
    const b = boatAt(ms)
    const s = BOAT_LOOK.size
    const p = onBoat(b[0], b[2], headingAt(ms), MAST_TOP[2] * s, 0, MAST_TOP[1] * s)
    waveAt(b[0], b[2], waveTime(), weather.value.wind, wp)
    p[1] += wp.y
    return p
  }

  /** Чайка сидит на топе мачты в `ms`, к камере боком; вертит головой (поворачивается всем телом),
   *  в луче (`BEAT.found`) встряхивается. */
  private mastGull(ms: number): void {
    const g = this.gull
    const t = ms / 1000
    g.node.position = this.mastWorld(ms)
    g.node.scale = MAST_GULL
    const look = 25 * Math.sin(t * 0.9) * smooth(0.4, 1, Math.abs(Math.sin(t * 0.45)))
    g.node.eulerAngles = [0, deg(headingAt(ms)) - 70 + look, 0]
    const shake = Math.max(0, 1 - Math.abs(ms - BEAT.found - 250) / 250)
    this.fold(t, shake)
  }

  /** Крылья сложены вдоль спины (сидит), `t` — время для лёгкого покачивания, `shake` 0…1 — встряхнулась. */
  private fold(t: number, shake = 0): void {
    const w = this.gull.wings
    foldWings(this.gull, 80 - 40 * shake, 8 - 2 * Math.sin(t * 2) + 30 * shake * Math.sin(t * 40))
    w[0].scale = [0.5, 1, 1]
    w[1].scale = [0.5, 1, 1]
  }

  private paintGull(lit: boolean): void {
    if (lit === this.gullLit) return
    this.gullLit = lit
    for (const p of this.gull.parts) p.material = lit ? this.gullMats.lit : this.gullMats.body
  }

  /** Всё пролога на `ms`: лодка, луч, скала, чайка, камера, свет. */
  private pose(ms: number): void {
    if (this.done) return
    const cam = this.scene.camera

    // лодка на пути, качается с волной
    const b = boatAt(ms)
    const h = headingAt(ms)
    waveAt(b[0], b[2], waveTime(), weather.value.wind, wp)
    this.boat.position = [b[0], wp.y, b[2]]
    this.boat.eulerAngles = [deg(wp.pitch), deg(h), deg(wp.roll)]

    // луч: тёмный → вспышка фонаря → ищет → на палубе → ведёт лодку → к пятну ночи
    const power = smooth(BEAT.lamp, BEAT.lamp + 300, ms)
    let sx: number
    let sz: number
    if (ms < BEAT.found) {
      const keys: V3[] = [...SWEEP, boatAt(BEAT.found + LEAD.from)]
      const p = along((i) => keys[i], keys.length, clamp01((ms - BEAT.lamp) / (BEAT.found - BEAT.lamp)))
      sx = p[0]
      sz = p[2]
    } else {
      const lead = lerp(LEAD.from, LEAD.lead, smooth(BEAT.found, BEAT.found + LEAD.leadIn, ms))
      const p = boatAt(ms + lead)
      const r = smooth(LEAD.release, LEAD.release + LEAD.releaseFor, ms)
      sx = lerp(p[0], spot.value.x, r)
      sz = lerp(p[2], spot.value.z, r)
    }
    beamOverride.x = sx
    beamOverride.z = sz
    beamOverride.power = power
    if (ms >= BEAT.lamp) this.beat("lamp", ms)
    if (ms >= BEAT.found) {
      this.beat("found", ms)
      this.lantern.material.color = BOAT_LOOK.lanternLit
    }

    // скала по курсу: проступает в пятне, вне его уходит под воду
    const near = Math.hypot(sx - ROCK.at[0], sz - ROCK.at[2])
    const rv = power * (1 - smooth(ROCK.reveal * 0.6, ROCK.reveal, near))
    this.rock.visible = rv > 0.02
    if (this.rock.visible) {
      this.rock.position = [ROCK.at[0], lerp(-2.2, 0, rv), ROCK.at[2]]
      const q = Math.round(rv * 24)
      if (q !== this.stoneQ) {
        this.stoneQ = q
        this.stone.color = hex(ROCK_LOOK.dark.map((d, i) => lerp(d, ROCK_LOOK.lit[i], q / 24)))
      }
    }
    this.foam.visible = rv > 0.02
    if (this.foam.visible) this.foam.material.color = "#eaf2ff" + Math.round(200 * rv).toString(16).padStart(2, "0")

    // чайка: на мачте → вспорхнула в луче → летит к маяку → на поручне
    this.poseGull(ms)

    // камера: палуба → за чайкой → у стекла → (под светом) план ночи
    const inside = ms >= FLASH.swap
    let at: V3
    if (inside) {
      cam.position = CAMERA.at
      cam.lookAt(CAMERA.lookAt)
      setFov(cam, CAMERA.fov)
      at = CAMERA.at
    } else if (ms < FLY.from) {
      // на палубе; к взлёту чайки камера чуть поднимает взгляд к чайке на мачте
      const d = this.deck(ms)
      const up = smooth(BEAT.gull - 1100, BEAT.gull, ms) * 0.35
      const m = this.mastWorld(ms)
      const look: V3 = [lerp(d.look[0], m[0], up), lerp(d.look[1], m[1], up), lerp(d.look[2], m[2], up)]
      cam.position = d.at
      cam.lookAt(look)
      setFov(cam, d.fov)
      at = d.at
    } else {
      // следом за чайкой: позади по касательной её пути и чуть выше
      const k = this.gullK(Math.min(ms, BEAT.perch))
      const g = this.gullAt(k)
      const a = this.gullAt(Math.max(0, k - 0.02))
      const b = this.gullAt(Math.min(1, k + 0.02))
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1
      const dx = (b[0] - a[0]) / tl
      const dz = (b[2] - a[2]) / tl
      const hl = Math.hypot(dx, dz) || 1
      const chase: V3 = [
        g[0] - dx * FLY.back + (dz / hl) * FLY.side,
        g[1] - ((b[1] - a[1]) / tl) * FLY.back + FLY.up,
        g[2] - dz * FLY.back - (dx / hl) * FLY.side,
      ]
      const deck = this.deck(FLY.from).at
      const join = smooth(FLY.from, FLY.from + FLY.join, ms)
      const glass = smooth(BEAT.perch, FLY.to, ms)
      at = [
        lerp(lerp(deck[0], chase[0], join), FLY.glass[0], glass),
        lerp(lerp(deck[1], chase[1], join), FLY.glass[1], glass),
        lerp(lerp(deck[2], chase[2], join), FLY.glass[2], glass),
      ]
      cam.position = at
      const toLamp = smooth(BEAT.perch - 300, FLY.to, ms)
      cam.lookAt([lerp(g[0], LAMP.x, toLamp), lerp(g[1], LAMP.y + 0.3, toLamp), lerp(g[2], LAMP.z, toLamp)])
      setFov(cam, lerp(FLY.fov[0], FLY.fov[1], smooth(FLY.from, FLY.to, ms)))
    }
    this.boatHalo(ms, cam)
    this.shore.follow(at, inside)
    if (inside) this.beat("enter", ms)

    // огонь маяка снаружи
    this.lampGlow(ms, power, cam, inside)
    this.farLights(ms, cam, inside)
    this.light(Math.max(flashAt(ms), foundAt(ms)), cam)
  }

  /** Доля пути чайки с мачты на поручень в `ms`: разгон со взлёта, долгое скольжение, мягкая посадка. */
  private gullK(ms: number): number {
    const u = clamp01((ms - BEAT.gull) / (BEAT.perch - BEAT.gull))
    return Math.min(1, u < 0.2 ? (u * u) / 0.4 : 1 - (Math.pow(1 - u, 2) * 0.8) / 0.64)
  }

  /** Точка пути чайки при доле `k`. */
  private gullAt(k: number): V3 {
    return along((i) => this.gullPath[i], this.gullPath.length, k)
  }

  /** Чайка в `ms` пролога. */
  private poseGull(ms: number): void {
    const g = this.gull
    const T = BEAT.perch - BEAT.gull
    if (ms < BEAT.gull) {
      // сидит на мачте; в луче — светлая
      this.paintGull(ms >= BEAT.found)
      this.mastGull(ms)
      return
    }
    this.beat("gull", ms)
    heldPerch.on = true
    const u = clamp01((ms - BEAT.gull) / T)
    const k = this.gullK(ms)
    const p = this.gullAt(k)
    const q = this.gullAt(Math.min(1, k + 0.01))
    g.node.scale = lerp(MAST_GULL, GULLS.perchScale, smooth(0.65, 1, u))
    this.paintGull(u < 0.35)
    if (u >= 1) {
      this.beat("perch", ms)
      this.sitPerch(ms / 1000)
      return
    }
    const since = ms - BEAT.gull
    // взлёт: присела и толкнулась, крылья раскрываются из сложенных
    const open = smooth(TAKEOFF.crouch * 0.5, TAKEOFF.crouch + TAKEOFF.open, since)
    const crouch = since < TAKEOFF.crouch ? Math.sin(Math.PI * clamp01(since / TAKEOFF.crouch)) : 0
    const yaw = Math.atan2(q[0] - p[0], q[2] - p[2])
    const climb = deg(Math.atan2(q[1] - p[1], Math.hypot(q[0] - p[0], q[2] - p[2]) || 1))
    // крен в поворот: по изменению курса впереди
    const r = this.gullAt(Math.min(1, k + 0.04))
    let turn = Math.atan2(r[0] - q[0], r[2] - q[2]) - yaw
    while (turn > Math.PI) turn -= 2 * Math.PI
    while (turn < -Math.PI) turn += 2 * Math.PI
    const bank = Math.max(-35, Math.min(35, -deg(turn) * 4))
    // взлёт и посадка — машет часто, посередине парит; фаза копится — частота меняется без рывка
    const busy = Math.max(1 - smooth(0.12, 0.38, u), smooth(0.72, 0.92, u))
    const dt = Math.max(0, Math.min(50, ms - this.flapMs))
    this.flapMs = ms
    this.flapAt += (dt / 1000) * lerp(TAKEOFF.glideFlap, TAKEOFF.flap, busy)
    const glide = (1 - busy) * smooth(0.3, 0.45, u) * (1 - smooth(0.62, 0.72, u))
    const w = g.wings
    w[0].scale = [lerp(0.5, 1, open), 1, 1]
    w[1].scale = [lerp(0.5, 1, open), 1, 1]
    let lift = 0
    if (open < 1) foldWings(g, 80 * (1 - open), 8 + 50 * open)
    else lift = flapWings(g, this.flapAt, 30 + 14 * busy, glide)
    g.node.position = [p[0], p[1] - 0.12 * crouch + 0.08 * lift, p[2]]
    g.node.eulerAngles = [-climb * 0.6 - 8 * crouch, deg(yaw), bank * (1 - busy * 0.5)]
  }

  /** Чайка сидит на поручне галереи (как в `gulls.ts`): к заливу боком, чуть покачивается. */
  private sitPerch(t: number): void {
    const g = this.gull
    const s = PERCH.spots[PERCH_SPOT]
    g.node.position = [s.x, PERCH.y, s.z]
    g.node.scale = GULLS.perchScale
    g.node.eulerAngles = [2 * Math.sin(t * 1.7), s.yaw + 6 * Math.sin(t * 0.4), 0]
    this.paintGull(false)
    this.fold(t)
  }

  /** Ореол огня на мачте лодки: лицом к камере; до луча тусклее, когда луч нашёл лодку — ярче. */
  private boatHalo(ms: number, cam: Camera): void {
    const b = boatAt(ms)
    const s = BOAT_LOOK.size
    const m = onBoat(b[0], b[2], headingAt(ms), MAST_LAMP[2] * s, 0, MAST_LAMP[1] * s + wp.y)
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
    const a = Math.round(clamp01(power * 0.85) * 255)
    const on = a > 0 && !inside
    if (this.glow.visible !== on) this.glow.visible = on
    if (!on) return
    const p = cam.position
    const d = Math.hypot(p.x - LAMP.x, p.y - LAMP.y, p.z - LAMP.z)
    const size = Math.max(LAMP_GLOW.min, (LAMP_GLOW.size * Math.min(1, d / LAMP_GLOW.far))) * burst
    this.glow.scale = [size, size, 1]
    this.glow.lookAt([p.x, p.y, p.z], "z")
    if (a !== this.glowQ) {
      this.glowQ = a
      this.glow.material.color = hex(LAMP_GLOW.color) + a.toString(16).padStart(2, "0")
    }
  }

  /** Огни у горизонта: ореолы лицом к камере, маяк-сосед вспыхивает раз в `period` с; в комнате скрыты. */
  private farLights(ms: number, cam: Camera, inside: boolean): void {
    if (this.far.visible === inside) this.far.visible = !inside
    if (inside) return
    const p = cam.position
    for (const h of this.halos) h.lookAt([p.x, p.y, p.z], "z")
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
   *  и чайка — как на стыке (лодка на пути в 14 с, чайка на поручне). */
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
    this.rock.visible = false
    this.foam.visible = false
    beamOverride.on = false
    this.lantern.material.color = BOAT_LOOK.lanternLit
    // лодка дальше идёт в гавань сама
    const b = boatAt(DURATION)
    this.sail = { x: b[0], z: b[2], h: headingAt(DURATION), sink: 1, on: true, t: 0 }
    // чайка — на поручне
    heldPerch.on = true
    this.perch = { on: true, leave: 0, t: 0 }
    this.sitPerch(0)
  }

  /** После пролога: лодка идёт к воротам и за ними прячется за молами; чайка сидит, на старте ночи улетает. */
  private after(): void {
    const dt = Time.dt
    const s = this.sail
    if (s.on) {
      s.t += dt
      const inGate = s.z > GATE.z
      const tx = GATE.x
      const tz = inGate ? GATE.z + 10 : GATE.z
      const want = Math.atan2(tx - s.x, tz - s.z)
      let d = want - s.h
      while (d > Math.PI) d -= 2 * Math.PI
      while (d < -Math.PI) d += 2 * Math.PI
      const turn = (SAIL.turn * Math.PI / 180) * dt
      s.h += Math.max(-turn, Math.min(turn, d))
      s.x += Math.sin(s.h) * SAIL.speed * dt
      s.z += Math.cos(s.h) * SAIL.speed * dt
      if (inGate) s.sink = Math.max(0, s.sink - dt / SAIL.sink)
      waveAt(s.x, s.z, waveTime(), weather.value.wind, wp)
      this.boat.position = [s.x, wp.y, s.z]
      this.boat.eulerAngles = [deg(wp.pitch), deg(s.h), deg(wp.roll)]
      this.boat.scale = BOAT_LOOK.size * Math.max(0.001, s.sink)
      if (s.sink <= 0) {
        s.on = false
        this.boat.visible = false
        evt("intro", "boat", "harbor")
      }
    }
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
    const flap = 36 * Math.sin(p.t * 14)
    g.wings[0].scale = [1, 1, 1]
    g.wings[1].scale = [1, 1, 1]
    g.wings[0].eulerAngles = [0, 0, -flap]
    g.wings[1].eulerAngles = [0, 0, flap]
    if (u >= 1) {
      p.on = false
      g.node.visible = false
      heldPerch.on = false
    }
  }
}
