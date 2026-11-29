// Луч и пятно: светящийся луч от фонаря (`LAMP`) к пятну (`spot`) с затуханием по длине, прожектор
// на воде и мягкое пятно-ореол; радиус и яркость — от завода (`lamp`, `beamRadius`). Туман по этапу
// ведёт `weather.ts`.
// Луч — плоская трапеция вдоль оси «фонарь → пятно», повёрнутая к камере (так у неё мягкие края, а у
// цилиндра-конуса были бы жёсткий силуэт и крышка). Конус и ореолы — свой аддитивный шейдер
// `assets/shaders/beam.mat` (свет прибавляется к ночи, сердцевина HDR под bloom, сгустки пыли вдоль луча);
// пока он не загрузился или на хосте без `.mat` — `Material.unlit` с alpha-смешением, как раньше.
import { clock } from "../core/clock"
import { BEAM, CRANK, HARBOR, LAMP, WAVE, beamBright, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { daylight, glass, lamp, phase, spot, weather } from "../core/state"
import { VIDEO } from "../core/video"
import { beamBlock } from "./beam-block"
import { LANTERN_AT } from "./shore"
import { CAMERA, WINDOW_DEPTH, fogVeil } from "./world"

/** Ролик снаружи (`VIDEO.outside`, #103): луч — из стекла лантерны башни (`LANTERN_AT`), а не из
 *  `LAMP` у пола галереи; конус начинается на `from` долях радиуса лантерны (внутри стекла) и повёрнут
 *  к настоящей камере; блик `beam-glare` — огонь фонаря: на `ahead` м впереди стекла к камере (иначе его
 *  закроет лантерна), поперечник `size` м, сила `glow`. Пятно на воде — там же, где велит ввод. */
const OUTSIDE = { from: 0.8, ahead: 2.6, size: 6, glow: 0.45 }

const LIGHT = {
  /** Тёплый свет лампы (sRGB). */
  rgb: [255, 226, 150],
  /** Альфа конуса у фонаря и у пятна при полном заводе (0…255). */
  coneNear: 110,
  coneFar: 26,
  /** Радиус конуса у фонаря, м. */
  lensRadius: 0.35,
  /** Яркость прожектора, лм, при полном заводе. Пятно на воде — своя unlit-текстура, прожектор только
   *  подсвечивает модели в нём: ярче — корабль и скала в пятне пересвечены в белую кляксу (#141). */
  lumens: 3.5e7,
  /** Ореол пятна — во сколько раз шире радиуса «в луче». */
  halo: 1.5,
  /** Вспышка на оборот рукояти (`crank`): прибавка яркости и ширины пятна, с — время затухания. */
  pulseBright: 0.7,
  pulseWide: 0.18,
  pulseTime: 0.35,
  /** У ближнего края (глубина от камеры `nearDepth` м) ореол сжимается до радиуса «в луче» (×1/halo),
   *  к `fullDepth` м — во всю ширину: иначе вблизи пятно растягивается на угол кадра. */
  nearDepth: 17,
  fullDepth: 36,
  /** Залитое стекло (`glass` = 1, #90): конус шире, ореол вокруг луча и пятна, блик на стекле. */
  wetWide: 0.3,
  hazeWide: 1.6,
  hazeAlpha: 0.55,
  spotHaze: 1.8,
  spotHazeAlpha: 0.5,
  glareSize: 1.5,
  glareAlpha: 0.5,
  /** Туман (`fogVeil` = 1, #107): ореол луча светится (доля силы залитого стекла), ореол пятна
   *  поднят над водой на `fogLift` м — туман в пятне горит (пелены рисуются раньше, ореол ложится поверх);
   *  ниже палубы: выше он лёг бы молочной плёнкой на корпус корабля в пятне (#141). Ширина ореолов в тумане. */
  fogGlow: 0.85,
  fogLift: 0.5,
  /** #156: ореол луча в тумане — столб чуть шире конуса; при 2,6 он у окна (близко к камере) ложился
   *  светлой плёнкой на дома берега. */
  fogWide: 1.3,
  fogSpot: 1.6,
  /** Пятно над гаванью (#145): ореол пятна (туман, стекло) слабее на эту долю — в шторм он ложился
   *  бледной пеленой на корабли у причала. Полная сила ближе `harborNear` м к середине гавани, к `harborFar` — 0. */
  harborDim: 0.7,
  harborNear: 10,
  harborFar: 22,
  /** Луч упёрся до воды (#174): пятно-блик на препятствии — м назад к фонарю от точки удара и
   *  поперечник в долях ширины конуса в этом месте. */
  hitBack: 0.5,
  hitSpot: 1.6,
  /** Предел раствора прожектора, °: вблизи он иначе заливает пол-кадра. */
  maxAngle: 44,
  /** У бокового края ореол сжимается по косинусу угла от оси кадра, но не меньше этой доли. */
  minSide: 0.55,
  /** Пятно-диск `beam-spot` — доля альфы: свет пятна рисует шейдер воды (`water.mat`, uniform `beam`),
   *  диск — только мягкий ореол поверх. */
  spotAlpha: 0.18,
  /** Ядро прожектора — доля `angle`: край подсветки на кораблях мягкий, а не кромкой. */
  innerFrac: 0.4,
}

/** Аддитивный шейдер луча (`beam.mat`). Сила — линейная яркость (HDR), сердцевина > 1 берёт bloom. */
const SHAFT = {
  /** Тёплый свет лампы, линейный. */
  tint: [1.0, 0.72, 0.36],
  /** Конус: сила тела, доля сердцевины (её пик = сила × доля у стекла), мягкость края, сгустки 0…1. */
  coneGlow: 0.26,
  coneCore: 5,
  coneSoft: 1.6,
  /** Сгустки слабые: при 0,55 / 0,8 луч читался пыльной комнатой, а не свежим воздухом. */
  coneDust: 0.2,
  /** Вдоль: проявление у стекла (доля длины), уровень тела у стекла и у пятна. */
  fadeIn: 0.08,
  near: 1,
  far: 0.35,
  /** У пятна луч гаснет к воде за столько метров высоты. */
  waterFade: 1.4,
  /** Ореол луча (стекло, туман): сила, мягкость, сгустки. */
  /** На залитом стекле (`glass` 1) столб ореола при 0,2 и ширине 2,1 мылил середину кадра в шторм. */
  hazeGlow: 0.11,
  hazeSoft: 2.6,
  hazeDust: 0.3,
  /** Ореол пятна и блик на стекле: сила и прибавка в центре. */
  /** Ореол пятна скромный: при 0,25 и ширине 2,4 в шторм тёплое облако белило корабли в пятне. */
  spotHazeGlow: 0.11,
  glareGlow: 0.3,
  glareCore: 2,
}

/** Текстура луча: u — поперёк (мягкие края), v — вдоль (0 у фонаря, 1 у пятна; тускнеет к пятну). */
const beamTexture = (soft = 1.3): Texture => {
  const W = 32
  const H = 64
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + 0.5) / H // на desktop v = 0 — последний ряд данных
    // у стекла окна луч проявляется плавно, а не обрезанной кромкой
    const fadeIn = Math.min(1, v / 0.1)
    const along = (LIGHT.coneNear + (LIGHT.coneFar - LIGHT.coneNear) * Math.pow(v, 0.7)) * fadeIn * fadeIn * (3 - 2 * fadeIn)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W
      const across = Math.pow(Math.max(0, 1 - Math.abs(2 * u - 1)), soft)
      const k = (j * W + i) * 4
      px[k] = LIGHT.rgb[0]
      px[k + 1] = LIGHT.rgb[1]
      px[k + 2] = LIGHT.rgb[2]
      px[k + 3] = Math.round(along * across)
    }
  }
  return Texture.fromPixels(W, H, px)
}

/** Трапеция луча в локальных осях: от фонаря (z = 0, полуширина `r0`) к пятну (z = −1, полуширина 1),
 *  плоскость XZ, нормаль +Y. Сетка 4×8, чтобы текстура не ломалась по диагонали трапеции. */
const beamGeometry = (r0: number): Geometry => {
  const C = 4
  const L = 8
  const vs: number[] = []
  const ns: number[] = []
  const uv: number[] = []
  const ix: number[] = []
  for (let l = 0; l <= L; l++) {
    const t = l / L
    const half = r0 + (1 - r0) * t
    for (let c = 0; c <= C; c++) {
      const s = c / C
      vs.push((2 * s - 1) * half, 0, -t)
      ns.push(0, 1, 0)
      uv.push(s, t)
    }
  }
  for (let l = 0; l < L; l++)
    for (let c = 0; c < C; c++) {
      const a = l * (C + 1) + c
      const b = a + 1
      const d = a + C + 1
      const e = d + 1
      ix.push(a, b, d, b, e, d)
    }
  return new Geometry(new Float32Array(vs), new Float32Array(ns), new Uint16Array(ix), new Float32Array(uv))
}

/** Мягкое пятно без ядра: ореол рассеянного света (пятно сквозь залитое стекло, блик на стекле). */
const hazeTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 232
      px[k + 2] = 172
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2.2))
    }
  return Texture.fromPixels(N, N, px)
}

/** Квад в плоскости XY (нормаль +Z), 1×1 с центром в нуле — блик, повёрнутый к камере. */
const faceQuad = (): Geometry =>
  new Geometry(
    new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    new Uint16Array([0, 1, 2, 0, 2, 3]),
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  )

/** Радиальный градиент пятна: яркое ядро, мягкий край. */
const spotTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const dx = (i + 0.5) / N - 0.5
      const dy = (j + 0.5) / N - 0.5
      const r = Math.min(1, Math.hypot(dx, dy) * 2)
      const core = r < 0.62 ? 1 : Math.max(0, 1 - (r - 0.62) / 0.38)
      const a = 255 * Math.pow(core, 1.6) * (0.75 + 0.25 * (1 - r))
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 236
      px[k + 2] = 180
      px[k + 3] = Math.round(a)
    }
  return Texture.fromPixels(N, N, px)
}

/** с — за сколько фонарь гаснет на рассвете. */
const DAWN_OUT = 2.5

/** Скретч-векторы для сеттеров узлов и `lookAt`: SDK копирует компоненты сразу, массив не хранит. */
const V3: [number, number, number] = [0, 0, 0]
const UP: [number, number, number] = [0, 0, 0]
const AIM: [number, number, number] = [0, 0, 0]
const HIT: [number, number, number] = [0, 0, 0]
const v3 = (o: [number, number, number], x: number, y: number, z: number): [number, number, number] => {
  o[0] = x
  o[1] = y
  o[2] = z
  return o
}

/** Пролог вступления (`intro.ts`, #125) ведёт луч сам: пока `on`, луч светит в точку `x`, `z` на воде
 *  силой `power` 0…1 (0 — фонарь погашен), а не в `spot`; конус повёрнут к настоящей камере (она снаружи).
 *  До старта ночи луч на игру не влияет: `spot` не трогается. */
export const beamOverride = { on: false, x: 0, z: 0, power: 0 }

const AT = { x: 0, z: 0, power: 1 }
/** Где луч светит на самом деле и с какой силой 0…1: в прологе — `beamOverride`, иначе `spot` (сила 1;
 *  рассвет и завод каждый учитывает сам). Читать вместо `spot` всем, кто откликается на свет (блики воды,
 *  скалы, чайки): `spot` в прологе ходит за наклоном телефона, и по нему гулял второй «луч» (#166).
 *  Возвращает общий объект — не хранить. */
export const beamAt = (): { x: number; z: number; power: number } => {
  const s = beamOverride.on ? beamOverride : spot.value
  AT.x = s.x
  AT.z = s.z
  AT.power = beamOverride.on ? beamOverride.power : 1
  return AT
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")

/** Рисует луч и пятно по `spot` и `lamp` — только читает их
 *  (пишут `device/input.ts` и `core/night.ts`). Подключает `src/boot.ts`. */
export class Beam extends System<"beam"> {
  private cone!: Mesh
  private disc!: Mesh
  /** Рассеяние на залитом стекле (`glass`): ореол вокруг луча, вокруг пятна и блик на стекле. */
  private haze!: Mesh
  private spotHaze!: Mesh
  private glare!: Mesh
  private light!: Light
  /** Аддитивные `beam.mat` конуса и ореолов — когда загрузились (до того и без них — unlit-фоллбэк). */
  private sCone: Material | null = null
  private sHaze: Material | null = null
  private sSpotHaze: Material | null = null
  private sGlare: Material | null = null
  /** Луч упёрся в препятствие до воды (#174, `beam-block.ts`). */
  private blocked = false
  private brightKey = -1
  /** Вспышка луча на оборот рукояти, 1 → 0 за `LIGHT.pulseTime` — даже при полном заводе. */
  private pulse = 0
  /** Рассвет: фонарь гаснет, 1 → 0 за `DAWN_OUT` с (снаружи на пролёте `finale.ts` луча уже нет). */
  private lit = 1
  /** Ролик снаружи (`VIDEO.outside`) — луч из лантерны башни. */
  private out = false

  protected onAttach(): void {
    const scene = this.scene
    this.cone = Mesh.from(beamGeometry(LIGHT.lensRadius / BEAM.radius), {
      name: "beam-cone",
      material: Material.unlit({ color: "#ffffff", map: beamTexture(), transparent: true, doubleSided: true }),
      castShadows: false,
    })
    this.disc = Mesh.plane({
      name: "beam-spot",
      normal: [0, 1, 0],
      material: Material.unlit({ color: "#ffffff", map: spotTexture(), transparent: true }),
      castShadows: false,
    })
    const hazeMap = hazeTexture()
    this.haze = Mesh.from(beamGeometry(0.5), {
      name: "beam-haze",
      material: Material.unlit({ color: "#ffffff00", map: beamTexture(3), transparent: true, doubleSided: true }),
      castShadows: false,
    })
    this.spotHaze = Mesh.plane({
      name: "beam-spot-haze",
      normal: [0, 1, 0],
      material: Material.unlit({ color: "#ffffff00", map: hazeMap, transparent: true }),
      castShadows: false,
    })
    this.glare = Mesh.from(faceQuad(), {
      name: "beam-glare",
      material: Material.unlit({ color: "#ffffff00", map: hazeMap, transparent: true, doubleSided: true }),
      castShadows: false,
      renderPriority: 7,
    })
    // тень прожектора (#174, одна 2D-карта): кастеры — только стены и крыши деревни (`village.ts`, 5 InstancedMesh),
    // за домом темно; вода и пятно — unlit, тень на них не ложится
    this.light = Light.spot({ color: "#ffe2a0", intensity: LIGHT.lumens, range: 140, angle: 20, castShadows: true })
    this.light.position = [LAMP.x, LAMP.y, LAMP.z]
    scene.add(this.cone, this.haze, this.disc, this.spotHaze, this.glare, this.light)
    bus.on("crank", () => { this.pulse = 1 })
    this.loadShaft()

    this.place()
  }

  /** Свой аддитивный шейдер на конус и ореолы — по экземпляру на узел; не загрузился — остаётся unlit. */
  private loadShaft(): void {
    const url = asset("../../assets/shaders/beam.mat")
    const S = SHAFT
    const one = (mesh: Mesh, radial: boolean, soft: number, dust: number, core: number, fade: number,
      done: (m: Material) => void): Promise<void> =>
      Material.load(url).then((m) => {
        m.set("tint", S.tint)
        m.set("glow", [0, core, soft, dust])
        m.set("along", [S.fadeIn, S.near, S.far, 0])
        m.set("mode", [radial ? 1 : 0, fade, 40, 0])
        mesh.material = m
        done(m)
      })
    Promise.all([
      one(this.cone, false, S.coneSoft, S.coneDust, S.coneCore, S.waterFade, (m) => { this.sCone = m }),
      one(this.haze, false, S.hazeSoft, S.hazeDust, 0, S.waterFade * 2, (m) => { this.sHaze = m }),
      one(this.spotHaze, true, 1, 0, 0, 1, (m) => { this.sSpotHaze = m }),
      one(this.glare, true, 1, 0, S.glareCore, 1, (m) => { this.sGlare = m }),
    ]).then(
      () => {
        this.brightKey = -1
        evt("beam", "shader")
      },
      (e) => evt("beam", "unlit", String(e).slice(0, 80).replace(/\s+/g, "_")),
    )
  }

  update(): void {
    if (this.pulse > 0) this.pulse = Math.max(0, this.pulse - clock.dt / LIGHT.pulseTime)
    // часы ночи на рассвете могут идти ×30 (F) — гасим по времени кадра SDK
    const on =
      daylight.value ? Math.max(0, this.lit - Time.dt / DAWN_OUT)
      : beamOverride.on ? Math.round(Math.max(0, Math.min(1, beamOverride.power)) * 50) / 50
      : 1
    if (on !== this.lit) {
      this.lit = on
      this.brightKey = -1
      const vis = on > 0
      this.cone.visible = vis
      this.haze.visible = vis
      this.disc.visible = vis
      this.spotHaze.visible = vis
      this.glare.visible = vis
      this.light.visible = vis
    }
    if (on <= 0) return
    this.place()
  }

  /** Множитель яркости севшей лампы: 1 при заводе ≥ `CRANK.low`, ниже — провалы до `BEAM.sputter`
   *  тем глубже, чем меньше завод. От игрового времени — та же ночь кадр в кадр. */
  private sputter(): number {
    const depth = Math.max(0, (CRANK.low - lamp.value) / CRANK.low)
    if (depth === 0) return 1
    const t = clock.now
    const w = 0.5 + 0.5 * Math.sin(t * 9.1) * Math.sin(t * 3.7 + 1.3)
    const dip = Math.max(0, w - 0.35) / 0.65
    return 1 - (1 - BEAM.sputter) * Math.min(1, 0.4 + depth) * dip
  }

  private cam: [number, number, number] = [0, 0, 0]
  /** Где камера (пролог снаружи маяка). */
  private camAt(): [number, number, number] {
    const p = this.scene.camera.position
    return v3(this.cam, p.x, p.y, p.z)
  }

  /** Конус, прожектор и пятно — к текущему `spot`, радиус и яркость — от `lamp`. */
  private place(): void {
    const s = beamAt()
    const p = this.pulse
    const R = beamRadius(lamp.value, glass.value) * (1 + LIGHT.pulseWide * p)
    // залитое стекло: «в луче» короче (R), но видимый конус шире и мягче — свет рассеян
    const g = Math.round(glass.value * 50) / 50
    const Rv = beamRadius(lamp.value, 0) * (1 + LIGHT.pulseWide * p) * (1 + LIGHT.wetWide * g)
    const out = VIDEO.outside
    if (out !== this.out) {
      this.out = out
      this.brightKey = -1
      this.light.position = v3(V3, LAMP.x, out ? LANTERN_AT.y : LAMP.y, LAMP.z)
    }
    const fx = LAMP.x
    const fy = out ? LANTERN_AT.y : LAMP.y
    const fz = LAMP.z
    const dx = s.x - fx
    const dy = 0 - fy
    const dz = s.z - fz
    const len = Math.hypot(dx, dy, dz)
    // #174: луч упирается в первое препятствие (дом, мол, бровка берега) — конус обрывается там, пятна на
    // воде нет. Только картинка: `spot` для кораблей прежний
    const tb = beamBlock(s.x, s.z)
    const blocked = tb < 0.999
    const bx = dx * tb, by = dy * tb, bz = dz * tb
    const blen = len * tb

    // трапеция начинается у стекла окна (`WINDOW_DEPTH` от фонаря по горизонтали), а не в фонаре:
    // внутри фонарной комнаты, у самой камеры, её яркий конец резала бы стена под окном;
    // лежит вдоль луча и повёрнута плоскостью к камере (up-hint — направление на камеру)
    const k0 = Math.min(0.5, (out ? LANTERN_AT.r * OUTSIDE.from : WINDOW_DEPTH) / Math.max(1, Math.hypot(bx, bz)))
    // скретч-массивы: сеттеры и `lookAt` SDK копируют компоненты сразу
    const cx = fx + bx * k0, cy = fy + by * k0, cz = fz + bz * k0
    // оборванный конус уже к концу — как настоящий конус на этой дальности (но не тоньше трети)
    const Rb = Rv * (blocked ? Math.max(0.35, tb) : 1)
    this.cone.position = v3(V3, cx, cy, cz)
    this.cone.scale = v3(V3, Rb, 1, blen * (1 - k0))
    const C0 = beamOverride.on || out ? this.camAt() : CAMERA.at
    const up = v3(UP, C0[0] - (fx + bx / 2), C0[1] - (fy + by / 2), C0[2] - (fz + bz / 2))
    const aim = v3(AIM, s.x, 0, s.z)
    const end = v3(HIT, fx + bx, fy + by, fz + bz)
    this.cone.lookAt(end, "-z", up)
    // туман (#107): тот же ореол вокруг луча и над пятном — луч светится в тумане, пятно поднимается над
    // низкими пеленами (`weather.ts`); блик на стекле — только от залитого стекла
    const fv = Math.round(fogVeil(weather.value.fog) * 50) / 50
    const wet = g > 0.02 || fv > 0.02
    if (this.haze.visible !== wet) this.haze.visible = wet
    if (this.spotHaze.visible !== (wet && !blocked)) this.spotHaze.visible = wet && !blocked
    const glareOn = out || g > 0.02
    if (this.glare.visible !== glareOn) this.glare.visible = glareOn
    if (out) {
      // огонь фонаря снаружи: впереди лантерны к камере, лицом к ней
      const c = C0
      const d = Math.hypot(c[0] - fx, c[1] - fy, c[2] - fz) || 1
      const a = Math.min(OUTSIDE.ahead, d * 0.3) / d
      this.glare.position = v3(V3, fx + (c[0] - fx) * a, fy + (c[1] - fy) * a, fz + (c[2] - fz) * a)
      this.glare.scale = v3(V3, OUTSIDE.size, OUTSIDE.size, 1)
      this.glare.lookAt(c, "z")
    }
    if (wet) {
      this.haze.position = v3(V3, cx, cy, cz)
      this.haze.scale = v3(V3, Rb * (LIGHT.hazeWide + (LIGHT.fogWide - LIGHT.hazeWide) * fv * (1 - g)), 1, blen * (1 - k0))
      this.haze.lookAt(end, "-z", up)
    }
    if (wet && !out) {
      // блик: там, где камера видит яркое начало луча сквозь стекло (плоскость широкой грани окна)
      const kb = k0 + 0.3 * (1 - k0)
      const px = fx + dx * kb, py = fy + dy * kb, pz = fz + dz * kb
      const C = CAMERA.at
      const planeZ = LAMP.z - WINDOW_DEPTH + 0.06
      const t = (C[2] - planeZ) / Math.max(0.1, C[2] - pz)
      this.glare.position = v3(V3, C[0] + (px - C[0]) * t, C[1] + (py - C[1]) * t, planeZ)
      const gs = LIGHT.glareSize * (0.6 + 0.4 * g)
      this.glare.scale = v3(V3, gs, gs * 0.8, 1)
      this.glare.lookAt(C, "z")
    }

    // над гребнями: волна шторма (`WAVE`) иначе перекрывает пятно
    const amp = WAVE.calmAmp + (WAVE.stormAmp - WAVE.calmAmp) * Math.max(0, Math.min(1, weather.value.wind))
    this.disc.position = v3(V3, s.x, 0.06 + amp, s.z)
    const depth = CAMERA.at[2] - s.z
    const t = Math.max(0, Math.min(1, (depth - LIGHT.nearDepth) / (LIGHT.fullDepth - LIGHT.nearDepth)))
    // у боковых краёв широкий кадр растягивает пятно ~1/cos² угла от оси — сжимаем
    const side = Math.cos(Math.atan2(Math.abs(s.x - CAMERA.at[0]), Math.max(1, depth)))
    const halo = (1 + (LIGHT.halo - 1) * t) * Math.max(LIGHT.minSide, side)
    this.disc.scale = v3(V3, R * 2 * halo, 1, R * 2 * halo)
    if (blocked) {
      // упёрся в крышу или мол: пятно — маленьким бликом там, где кончился конус (чуть к фонарю, над скатом)
      const back = LIGHT.hitBack / Math.max(1, blen)
      this.disc.position = v3(V3, fx + bx * (1 - back), fy + by * (1 - back), fz + bz * (1 - back))
      const hs = Rb * LIGHT.hitSpot
      this.disc.scale = v3(V3, hs, 1, hs)
    }
    if (wet) {
      this.spotHaze.position = v3(V3, s.x, 0.05 + amp + LIGHT.fogLift * fv, s.z)
      const hs = Rv * 2 * halo * (LIGHT.spotHaze + (LIGHT.fogSpot - LIGHT.spotHaze) * fv * (1 - g))
      this.spotHaze.scale = v3(V3, hs, 1, hs)
    }

    this.light.lookAt(aim)
    const ang = Math.min(LIGHT.maxAngle, (2 * Math.atan((R * 1.25) / len) * 180) / Math.PI)
    this.light.angle = ang
    this.light.innerAngle = ang * LIGHT.innerFrac

    // шейдер: сгустки плывут по игровым часам (та же ночь кадр в кадр), шум — в метрах вдоль луча
    const ln = blen * (1 - k0)
    if (this.sCone) {
      this.sCone.set("along", [SHAFT.fadeIn, SHAFT.near, SHAFT.far, clock.now])
      this.sCone.set("mode", [0, SHAFT.waterFade, ln, 0])
    }
    if (this.sHaze && wet) {
      this.sHaze.set("along", [SHAFT.fadeIn, SHAFT.near, SHAFT.far, clock.now])
      this.sHaze.set("mode", [0, SHAFT.waterFade * 2, ln, 0])
    }

    // яркость от завода (садится сильнее радиуса) и стекла: тусклый, но не гаснет; ниже `CRANK.low` — «чихает»
    const k = beamBright(lamp.value) * (beamRadius(1, glass.value) / BEAM.radius) * this.sputter() // brightFloor…1
    // пятно над гаванью — ореол тише: корабли у причала не тонут в пелене
    const hd = Math.hypot(s.x - HARBOR.x, s.z - (HARBOR.z + HARBOR.moleLen / 2))
    const hk = Math.round(Math.max(0, Math.min(1, (LIGHT.harborFar - hd) / (LIGHT.harborFar - LIGHT.harborNear))) * 10) / 10
    if (blocked !== this.blocked) {
      this.blocked = blocked
      evt("beam", blocked ? "blocked" : "clear", "x=" + s.x.toFixed(1), "z=" + s.z.toFixed(1), "t=" + tb.toFixed(2))
    }
    const bright = Math.round(k * 50) * 100 + Math.round(p * 20) + g * 1e5 + fv * 1e7 + hk * 1e9
    if (bright !== this.brightKey || this.lit < 1) {
      this.brightKey = bright
      const kk = (Math.round(k * 50) / 50) * this.lit
      const pp = Math.round(p * 20) / 20
      this.light.intensity = LIGHT.lumens * kk * (1 + LIGHT.pulseBright * pp)
      // сквозь залитое стекло ядро луча и пятна тусклее, свет уходит в ореол
      const sharp = 1 - 0.45 * g
      const coneK = Math.min(1, kk + 0.4 * pp) * sharp
      this.disc.material.color = "#ffffff" + hex2(255 * LIGHT.spotAlpha * Math.min(1, 0.4 + 0.6 * kk + 0.3 * pp) * sharp)
      const lk = Math.min(1, kk + 0.3 * pp)
      const hz = Math.max(g, fv * LIGHT.fogGlow)
      const hazeK = LIGHT.hazeAlpha * hz * lk
      const spotHazeK = LIGHT.spotHazeAlpha * hz * lk * (1 - LIGHT.harborDim * hk)
      // снаружи блик — огонь фонаря: его сила — `OUTSIDE.glow` в долях `SHAFT.glareGlow`
      const glareK = LIGHT.glareAlpha * (this.out ? OUTSIDE.glow / SHAFT.glareGlow : g) * lk
      const S = SHAFT
      // шейдер: сила ∝ тем же долям, что альфа фоллбэка; вспышка рукояти — ярче сердцевина
      if (this.sCone) this.sCone.set("glow", [S.coneGlow * coneK, S.coneCore * (1 + 0.5 * pp), S.coneSoft, S.coneDust])
      else this.cone.material.color = "#ffffff" + hex2(255 * coneK)
      if (this.sHaze) this.sHaze.set("glow", [S.hazeGlow * hazeK / LIGHT.hazeAlpha, 0, S.hazeSoft, S.hazeDust])
      else this.haze.material.color = "#ffffff" + hex2(255 * hazeK)
      if (this.sSpotHaze) this.sSpotHaze.set("glow", [S.spotHazeGlow * spotHazeK / LIGHT.spotHazeAlpha, 0, 1, 0])
      else this.spotHaze.material.color = "#ffffff" + hex2(255 * spotHazeK)
      if (this.sGlare) this.sGlare.set("glow", [S.glareGlow * glareK / LIGHT.glareAlpha, S.glareCore, 1, 0])
      else this.glare.material.color = "#ffffff" + hex2(255 * glareK)
    }
  }
}
