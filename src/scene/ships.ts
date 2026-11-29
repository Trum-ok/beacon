// Корабли: потерян / в луче / в гавани / разбит (и «переждал» на рассвете); руление «иди к пятну» с
// ограниченной скоростью поворота, без физики — только расстояния до пятна, скал и ворот. Единственный
// писатель `fleet`; шлёт `ship`, `call`, `warn` (`core/events.ts`). Два типа: рыбацкая лодка
// `fishing_boat.glb` и шхуна `cargo` (#92) — своя геометрия из простых форм в палитре пака (корпус,
// две мачты с прямыми парусами, кливер), ход медленнее и тяжелее (`SCHOONER`). У обоих фонарь-огонёк
// на мачте (его видно на всём заливе); шлюпка — `rowboat.glb` с вёслами `oar.glb`. Качание — `waveAt`.
import { BAY, FLASH, HARBOR, LAMP, SCHOONER, SHIP, SHORE, STEAMER, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { STAGES } from "../core/night"
import type { ShipInfo, ShipKind, ShipState } from "../core/report"
import { clock } from "../core/clock"
import { daylight, fleet, glass, lamp, nightTime, phase, spot, stage, weather } from "../core/state"
import { waveAt, type WavePoint } from "../core/wave"
import { WINDOW_DEPTH, fogVeil } from "./world"
import { Wakes, lightTexture } from "./wakes"
import { Bows, type Surf, surfOf } from "./surf"
import { Bay, GATE, GATE_RADIUS, type Kit, foamTexture, inGate, kit, modelParts, revealRock, rng, rocks } from "./bay"

const NAMES = [
  "Чайка", "Надежда", "Пеликан", "Старый Ворон", "Ласточка", "Тихоня", "Марта", "Звёздочка", "Бриз",
  "Святой Пётр", "Селёдка", "Утренняя", "Капля", "Норд", "Сонная Сельдь", "Добрый Ветер", "Ёрш", "Вера",
]

/** Тонкая настройка лодки, которой нет в `SHIP` (там — ощущение руления). */
const BOAT = {
  /** с — между появлениями кораблей (плюс случайная добавка `spawnJitter`). */
  spawnGap: 5,
  spawnJitter: 4,
  /** с — после крушения новый не появляется (крушение — главный кадр, луч на нём); м — и потом
   *  не у горизонта прямо за разбитым (в перспективе встал бы над ним). */
  wreckQuiet: 3,
  wreckColumn: 9,
  /** м — ближе этого к цели корабль сбавляет ход (не кружит вокруг пятна). */
  arrive: 5,
  /** м — если пятно ближе этого к воротам, корабль в луче правит прямо в ворота. */
  gateLure: 14,
  /** рад/с — как сильно гуляет курс потерянного. */
  wander: 0.18,
  /** м — отступ от края акватории, у которого потерянный поворачивает обратно. */
  margin: 3,
  /** м — цель разворота у края не ближе этого к скале у середины залива. */
  edgeAway: 14,
  /** м — сверх `warnRadius`: потерянный в этой зоне скалы, идущий на неё, отворачивает. */
  avoidExtra: 4,
  /** × дрейфа — подгребает, когда отворачивает от скалы (течение шторма иначе дотащит). */
  avoidBoost: 1.8,
  /** с — между зовами потерянного (плюс случайная добавка). */
  callGap: 9,
  callJitter: 7,
  /** м/с — ход в гавани (сам, без луча) и шлюпки после крушения. */
  harborSpeed: 2.2,
  /** Стоящий у причала покачивается на швартовах (вода в гавани почти гладкая — иначе стоит мёртво):
   *  крен и дифферент, °, осадка, м, частота, рад/с; у каждой лодки своя фаза. */
  mooredRoll: 3.2,
  mooredPitch: 1.4,
  mooredBob: 0.07,
  mooredRate: 1.3,
  /** Шлюпка — фон («все целы»), не задача: на луч не отвечает, быстро уходит в гавань. */
  lifeboatSpeed: 2.6,
  /** с — сколько тонет разбитый. */
  sink: 5,
  /** с — всплеск крушения: вспышка и кольца пены в точке удара; сколько показана скала после удара. */
  splash: 3.6,
  rockReveal: 4,
  /** Брызги удара: капель, м/с вверх и вбок, с — сколько летят. Мелкие и короткие: в первые кадры
   *  главное — лодка у скалы и шлюпка, а не белая клякса под bloom (#141). */
  drops: 8,
  dropUp: 5,
  dropOut: 2.6,
  dropLife: 0.8,
  /** Масштаб модели (лодка 1,7 × 3,7 м, мачта ~3,1 м; шлюпка 1 × 2,35 м) — один на всём заливе: дальний
   *  корабль мельче ближнего, как велит перспектива. Различим он огнями: фонарь и ореол к дальнему краю
   *  крупнее — ×(1 + farLight) (корпус не растёт). */
  size: 2.1,
  lifeboatSize: 1.75,
  farLight: 0.9,
  /** Туман (#156, `fogVeil` = 1): ореол фонаря корабля вне луча шире — размытый огонь в мгле, по нему
   *  корабль и ищут; в луче ореол обычный (корпус и так виден). */
  fogGlow: 1.6,
  /** Масштаб у причала: гавань у самого маяка — там лодка и так крупная, а мест под шесть. */
  dockSize: 0.95,
  /** Гц и доля «горит» — мигание фонаря потерянного (заметное: гаснет целиком). */
  blinkHz: 1.1,
  blinkOn: 0.5,
  /** Сигнал (просит ответа, #89): мигает чаще, огонь ярче, ореол крупнее — его видно на всём заливе. */
  signalHz: 2.6,
  signalOn: 0.55,
  /** Кольцо сигнала (#108), м в осях лодки (× масштаб модели): раз в `ringEvery` вспышек огня расходится
   *  от доли `ringFrom` до полного радиуса и гаснет; на ответ схлопывается во вспышку за `ringCollapse` с. */
  signalRing: 3.4,
  ringFrom: 0.3,
  ringEvery: 2,
  ringCollapse: 0.35,
  /** pt — радиус тап-зоны вокруг фонаря сигнала на экране (≥ 44 pt в поперечнике): попасть и по дальнему. */
  tapZone: 30,
  /** Луч-«вспых» вверх от фонаря сигнала (м в осях лодки — с масштабом модели 2–6 м над мачтой), ширина. */
  flareH: 3.2,
  flareW: 0.9,
  /** с — вспышка в ответ: всплеск у точки тапа, луч от окна, кольцо на воде; отклик корабля «понял». */
  flash: 0.5,
  ack: 0.9,
  /** Наибольший шаг симуляции, с (при ускорении ночи кадр делится на шаги). */
  step: 1 / 30,
}

/** Появление (только картинка: место, курс и `[evt]` по сиду — прежние). Корабль не возникает в точке
 *  появления, а приходит из-за горизонта: первые `time` с он нарисован позади по курсу появления (до
 *  `back` м — за дальним краем залива, в дымке; подходит с замедлением по степени `ease`, к концу
 *  отставание гаснет без рывка) — сразу на воде, не всплывает (#167): за первую долю `show` корпус
 *  проступает из дымки (растёт из точки), огонь разгорается за первую `light` долю. */
const ARRIVE = { time: 6, back: 20, ease: 2, show: 0.3, light: 0.3 }

/** Плавный ход на картинке (#167; только картинка — симуляция, `[evt]` и сценарии ввода прежние).
 *  Руление в симуляции резкое: поворот сразу на полной `turnRate`, ход к свету набирается с ускорением
 *  до ~10 м/с². Нарисованный корабль догоняет симуляционный критически демпфированной пружиной: по месту
 *  — `pos` (1/с; отставание на полном ходу ≈ 2·v/pos м), по курсу — `yaw`. Ускорение и скорость поворота
 *  на картинке нарастают плавно, без рывка; дальше `snap` м (скачок) — сразу на месте. */
const GLIDE = { pos: 4.5, yaw: 5, snap: 12, step: 1 / 60 }

/** Огни и пена. Потерянный — тёплый оранжевый мигающий огонёк; в луче — ровный светлый и пена следом;
 *  в гавани — ровный огонь и флажок. Ореол маленький и бледный — силуэт лодки не закрывает. */
const LOOK = {
  lanternLost: "#ffa955",
  lanternLit: "#fff1c4",
  glowLost: "#ffb36a48",
  glowLit: "#fff0c02c",
  flags: ["#ff5a4a", "#ffd23c", "#4ad0ff", "#7dff8a", "#ff7ad9"],
  /** Шлюпка — приглушённо-оранжевая, без огонька и свечения: фон, а не цель для луча. */
  lifeboat: "#c07a52",
  /** Брызги и искра удара — пена, не белый свет: под bloom чисто-белое расплывается в кляксу. */
  splash: "#c9d6e2",
  /** Сигнал: тёплый горячий огонь, мигает с мягким ореолом-сферой. */
  lanternSignal: "#ffe6a8",
  glowSignal: "#ffc87050",
  /** Кольцо сигнала (плоскость к камере): цвет; прозрачность — по ходу пульса (у каждой лодки свой материал). */
  ring: "#ffd58a",
  /** Луч-«вспых» над сигналом: тёплый белый, прозрачность — по текстуре (ядро у фонаря, к верху тает). */
  flare: "#fff0c8e0",
  /** Паруса шхуны: тёплое кремовое полотно с лёгким своим светом — силуэт на тёмной воде и вне луча.
   *  Не белое: под прожектором белое уходит в пересвет, а в дождь под синими пеленами — в серую кляксу;
   *  тёплый тон держится против синего (#141). */
  sail: "#f4d9a0",
  sailGlow: "#8a6430",
  /** Вспышка в ответ на тап (цвет; прозрачность — по ходу вспышки). */
  flash: "#ffe9a8",
}

/** лм — точечный свет вспышки на пике (гаснет вместе с ней). */
const FLASH_LUMENS = 400000

/** Где на модели лодки (до масштаба) фонарь на мачте, флажок, ходовой огонь левого борта (правый —
 *  зеркально по x) и корма — от неё тянется кильватер (`wakes.ts`). Нос — +z, левый борт — +x. */
const RIG = {
  lantern: [0, 3.2, 0.3] as [number, number, number],
  flag: [0, 2.55, -0.3] as [number, number, number],
  side: [0.8, 1.35, 0.5] as [number, number, number],
  stern: 1.7,
  /** м от центра до форштевня — от него бурун (`surf.ts`). */
  bow: 1.75,
}

type V3 = [number, number, number]


/** Шхуна (до масштаба, нос — +z): корпус 1,9 × 6,4 м, фок-мачта 4,3 м у носа, грот-мачта 5 м; на
 *  каждой два прямых паруса поперёк корпуса (идёт к берегу — паруса к камере, силуэт крупный), кливер
 *  на бушприте. Огонь — на топе грот-мачты, флажок — на фок-мачте. */
const SCH = {
  length: 6.4,
  fore: { z: 1.3, top: 4.3, sails: [[1.4, 2.8, 1.25, 1.05], [2.95, 4.05, 0.95, 0.7]] },
  main: { z: -0.7, top: 5.0, sails: [[1.5, 3.1, 1.35, 1.15], [3.25, 4.65, 1.0, 0.75]] },
  lantern: [0, 5.15, -0.7] as V3,
  flag: [0, 4.0, 1.25] as V3,
  side: [1.0, 1.3, 1.4] as V3,
  stern: 3.0,
  bow: 3.1,
  /** Масштаб у берега (лодка — `BOAT.size`), у причала (длина там — как у лодки). */
  size: 1.7,
  dockSize: 0.58,
}

/** Ходовые огни (#127): левый борт красный, правый зелёный — плоскость к камере с ядром и ореолом
 *  (`lightTexture`), размер — м до масштаба модели. У кораблей в пути, и вне луча: виден курс. */
const RUN = { port: "#ff5a48", star: "#5dff8e", size: 1.25 }
let runTex: Texture | null = null

/** Клетки палитры `BOAT_PALETTE` (столбец, ряд) для граней шхуны. */
const CELL = { hull: [0, 2], stripe: [7, 2], deck: [0, 0], wood: [2, 0], sail: [7, 2], cabin: [0, 3] } as const

type Buf = { pos: number[]; nor: number[]; uv: number[] }
type Cell = readonly [number, number]
const newBuf = (): Buf => ({ pos: [], nor: [], uv: [] })
const geometryOf = (b: Buf): Geometry => {
  const idx = new Uint16Array(b.pos.length / 3)
  for (let i = 0; i < idx.length; i++) idx[i] = i
  return new Geometry(new Float32Array(b.pos), new Float32Array(b.nor), idx, new Float32Array(b.uv))
}

/** Плоские грани в буфер `to` (палитра пака, UV — в центр клетки): треугольник, четырёхугольник, ящик
 *  и корпус кольцами борта (палуба, полоса, днище) по полуширинам `half` [x, z] от кормы к носу. */
const faceKit = () => {
  const at = { to: newBuf() }
  const tri = (a: V3, b: V3, c: V3, cell: Cell, out?: V3): void => {
    const buf = at.to
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(n[0], n[1], n[2]) || 1
    n = n.map((x) => x / l)
    // наружу от точки `out` (корпус) — грани с верной стороны и при любом обходе
    if (out) {
      const m = [(a[0] + b[0] + c[0]) / 3 - out[0], (a[1] + b[1] + c[1]) / 3 - out[1], (a[2] + b[2] + c[2]) / 3 - out[2]]
      if (m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0) {
        n = n.map((x) => -x)
        ;[b, c] = [c, b]
      }
    }
    for (const p of [a, b, c]) {
      buf.pos.push(...p)
      buf.nor.push(...n)
      buf.uv.push((cell[0] + 0.5) / 8, (cell[1] + 0.5) / 8)
    }
  }
  const quad = (a: V3, b: V3, c: V3, d: V3, cell: Cell, out?: V3): void => {
    tri(a, b, c, cell, out)
    tri(a, c, d, cell, out)
  }
  const hull = (half: [number, number][], deckY: number, cells: { stripe: Cell; hull: Cell; deck: Cell }): void => {
    const ring = (k: number, dz: number, y: number): V3[] => {
      const r = half.map(([x, z]) => [x * k, y, z * (1 - dz)] as V3)
      const l = half.slice(0, -1).reverse().map(([x, z]) => [-x * k, y, z * (1 - dz)] as V3)
      return [...r, ...l]
    }
    const deck = ring(1, 0, deckY)
    const band = ring(0.98, 0.01, deckY - 0.2)
    const keel = ring(0.42, 0.1, -0.35)
    const mid: V3 = [0, 0.3, 0]
    for (let i = 0; i < deck.length; i++) {
      const j = (i + 1) % deck.length
      quad(deck[i], deck[j], band[j], band[i], cells.stripe, mid)
      quad(band[i], band[j], keel[j], keel[i], cells.hull, mid)
      tri([0, deckY - 0.04, 0], deck[i], deck[j], cells.deck, [0, 0, 0])
    }
  }
  const box = (c: V3, s: V3, cell: Cell): void => {
    const [x0, y0, z0] = [c[0] - s[0] / 2, c[1] - s[1] / 2, c[2] - s[2] / 2]
    const [x1, y1, z1] = [c[0] + s[0] / 2, c[1] + s[1] / 2, c[2] + s[2] / 2]
    const P = (x: number, y: number, z: number): V3 => [x, y, z]
    quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), cell, c)
    quad(P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1), cell, c)
    quad(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), cell, c)
    quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), cell, c)
    quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), cell, c)
  }
  /** Многогранная труба (`n` граней) с крышкой: низ — `c[1] - h / 2`. */
  const prism = (c: V3, r: number, h: number, n: number, cell: Cell, cap: Cell): void => {
    const y0 = c[1] - h / 2, y1 = c[1] + h / 2
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2
      const p = (a: number, y: number): V3 => [c[0] + Math.cos(a) * r, y, c[2] + Math.sin(a) * r]
      quad(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), cell, c)
      tri([c[0], y1, c[2]], p(a0, y1), p(a1, y1), cap, [c[0], y0, c[2]])
    }
  }
  /** Брус от `a` до `b` прямоугольного сечения `w` × `h` (h — по вертикали, у отвесного — по z): леер,
   *  ванта, привальный брус, полоса по борту. Без торцов (не видны). */
  const rod = (a: V3, b: V3, w: number, h: number, cell: Cell): void => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const dl = Math.hypot(d[0], d[1], d[2]) || 1
    const t = d.map((x) => x / dl)
    const ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]
    let s = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]]
    const sl = Math.hypot(s[0], s[1], s[2]) || 1
    s = s.map((x) => x / sl)
    const u = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]
    const c = (p: V3, i: number, j: number): V3 => [
      p[0] + (s[0] * i * w + u[0] * j * h) / 2,
      p[1] + (s[1] * i * w + u[1] * j * h) / 2,
      p[2] + (s[2] * i * w + u[2] * j * h) / 2,
    ]
    const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
    const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = corners[k], [i1, j1] = corners[(k + 1) % 4]
      quad(c(a, i0, j0), c(a, i1, j1), c(b, i1, j1), c(b, i0, j0), cell, mid)
    }
  }
  /** Брус по ломаной (по точкам контура борта) и зеркально по x, если `mirror`. */
  const rail = (path: V3[], w: number, h: number, cell: Cell, mirror = true): void => {
    for (const sx of mirror ? [1, -1] : [1])
      for (let i = 0; i + 1 < path.length; i++) {
        const p = path[i], q = path[i + 1]
        rod([p[0] * sx, p[1], p[2]], [q[0] * sx, q[1], q[2]], w, h, cell)
      }
  }
  /** Спасательный круг: кольцо радиуса `R` (толщина `r`) в плоскости, перпендикулярной оси `axis`
   *  (стенка рубки по борту — "x", по корме — "z"); сегменты по очереди в клетках `cells` (красно-белый). */
  const lifering = (c: V3, axis: "x" | "z", R: number, r: number, cells: Cell[]): void => {
    const n = 8
    const nrm: V3 = axis === "x" ? [1, 0, 0] : [0, 0, 1]
    const e1: V3 = [0, 1, 0]
    const e2: V3 = axis === "x" ? [0, 0, 1] : [1, 0, 0]
    const P = (a: number, k: number): V3 => {
      const cr = Math.cos(a), sr = Math.sin(a)
      const d: V3 = [e1[0] * cr + e2[0] * sr, e1[1] * cr + e2[1] * sr, e1[2] * cr + e2[2] * sr]
      // сечение ромбом: наружу, к стенке, внутрь, от стенки
      const off = [[d, r], [nrm, r], [d, -r], [nrm, -r]][k] as [V3, number]
      return [c[0] + d[0] * R + off[0][0] * off[1], c[1] + d[1] * R + off[0][1] * off[1], c[2] + d[2] * R + off[0][2] * off[1]]
    }
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2
      const am = (a0 + a1) / 2
      const mid: V3 = [c[0] + (e1[0] * Math.cos(am) + e2[0] * Math.sin(am)) * R, c[1] + (e1[1] * Math.cos(am) + e2[1] * Math.sin(am)) * R, c[2] + (e1[2] * Math.cos(am) + e2[2] * Math.sin(am)) * R]
      for (let k = 0; k < 4; k++) quad(P(a0, k), P(a1, k), P(a1, (k + 1) % 4), P(a0, (k + 1) % 4), cells[i % cells.length], mid)
    }
  }
  // то же сечение, что у `hull`: полоса до deckY − 0,2 (k 0,98, dz 0,01), ниже — к килю (y −0,35, k 0,42, dz 0,1)
  const section = (deckY: number, y: number): { k: number; dz: number } => {
    const t = (y + 0.35) / (deckY - 0.2 + 0.35)
    return { k: 0.42 + (0.98 - 0.42) * t, dz: 0.1 - 0.09 * t }
  }
  /** Полуширина борта корпуса `hull(half, deckY)` на высоте `y` (ниже полосы) у `z` — куда сажать иллюминатор. */
  const sideX = (half: [number, number][], deckY: number, y: number, z: number): number => {
    let w = half[0][0]
    for (let i = 0; i + 1 < half.length; i++) {
      const [x0, z0] = half[i], [x1, z1] = half[i + 1]
      if (z >= z0 && z <= z1) w = x0 + ((x1 - x0) * (z - z0)) / (z1 - z0)
    }
    return w * section(deckY, y).k
  }
  /** Пояс по борту корпуса `hull(half, deckY)` между высотами `y0`…`y1` (ватерлиния), чуть навыкат. */
  const belt = (half: [number, number][], deckY: number, y0: number, y1: number, cell: Cell): void => {
    const ring = (y: number): V3[] => {
      const s = section(deckY, y)
      const k = s.k * 1.02, dz = s.dz
      const r = half.map(([x, z]) => [x * k, y, z * (1 - dz)] as V3)
      const l = half.slice(0, -1).reverse().map(([x, z]) => [-x * k, y, z * (1 - dz)] as V3)
      return [...r, ...l]
    }
    const lo = ring(y0), hi = ring(y1)
    const mid: V3 = [0, (y0 + y1) / 2, 0]
    for (let i = 0; i < lo.length; i++) {
      const j = (i + 1) % lo.length
      quad(hi[i], hi[j], lo[j], lo[i], cell, mid)
    }
  }
  /** Привальный брус по кромке палубы корпуса `hull(half, deckY)` — светлый планширь, и через корму. */
  const gunwale = (half: [number, number][], deckY: number, cell: Cell): void => {
    const path = half.map(([x, z]) => [x + 0.02, deckY + 0.03, z] as V3)
    rail(path, 0.12, 0.07, cell)
    rod([half[0][0], deckY + 0.03, half[0][1]], [-half[0][0], deckY + 0.03, half[0][1]], 0.12, 0.07, cell)
  }
  /** Иллюминаторы по обоим бортам корпуса `hull(half, deckY)` на высоте `y` у точек `zs`. */
  const portholes = (half: [number, number][], deckY: number, y: number, zs: number[], cell: Cell): void => {
    for (const z of zs) {
      const x = sideX(half, deckY, y, z) + 0.02
      for (const sx of [1, -1]) box([sx * x, y, z], [0.04, 0.15, 0.15], cell)
    }
  }
  return { at, tri, quad, hull, box, prism, rod, rail, lifering, belt, gunwale, portholes }
}

/** Клетки палитры для деталей всех кораблей (`BOAT_PALETTE`, ни одну не перекрашивает облик ни у какого
 *  типа): светлое дерево планширя, белая ватерлиния и полоса круга, тёплое стекло иллюминаторов, тёмное
 *  дерево ящиков, ржавая бочка и её крышка, канат вант, оранжевый и тёмно-красный (круг у пароходика). */
const DCELL = {
  cap: [2, 3], white: [0, 1], glass: [5, 2], crate: [2, 0], barrel: [2, 2], lid: [6, 0], rope: [3, 2],
  yellow: [4, 1], red: [1, 1], deepRed: [4, 3], orange: [5, 1], dark: [3, 3],
} as const

/** Ящики и бочка на палубе (высота палубы `y`): у каждого корабля свои места. */
const cargoOn = (f: ReturnType<typeof faceKit>, y: number, crates: [number, number, number][], barrels: [number, number][]): void => {
  for (const [x, z, s] of crates) {
    f.box([x, y + s / 2, z], [s, s, s], DCELL.crate)
    // светлая обвязка поперёк — ящик читается ящиком, а не кубом
    f.box([x, y + s / 2, z], [s + 0.02, s * 0.18, s + 0.02], DCELL.cap)
  }
  for (const [x, z] of barrels) {
    f.prism([x, y + 0.18, z], 0.14, 0.36, 8, DCELL.barrel, DCELL.lid)
    f.prism([x, y + 0.18, z], 0.15, 0.06, 8, DCELL.dark, DCELL.dark)
  }
}

/** Детали рыбацкой лодки поверх модели пака (до масштаба; контур борта снят с `fishing_boat.glb`):
 *  светлый планширь, белая ватерлиния, иллюминаторы, спасательный круг на рубке, ванты и штаг мачты,
 *  ящики и бочка на баке. Одна геометрия на все лодки, материал — облик корпуса (тот же draw-материал). */
const fishingGeometry = (): Geometry => {
  const f = faceKit()
  // кромка фальшборта (x, верх, z) от кормы к носу
  const top: V3[] = [[0.6, 0.91, -1.82], [0.79, 0.89, -1.1], [0.81, 0.9, -0.2], [0.72, 0.97, 0.7], [0.46, 1.09, 1.35], [0.05, 1.19, 1.83]]
  f.rail(top.map(([x, y, z]) => [x + 0.02, y, z] as V3), 0.11, 0.06, DCELL.cap)
  f.rod([0.62, 0.91, -1.83], [-0.62, 0.91, -1.83], 0.11, 0.06, DCELL.cap)
  // ватерлиния: борт на высоте 0,3
  const wl: V3[] = [[0.57, 0.3, -1.8], [0.74, 0.3, -1.1], [0.76, 0.3, -0.2], [0.68, 0.3, 0.7], [0.44, 0.3, 1.35], [0.06, 0.3, 1.82]]
  f.rail(wl, 0.07, 0.09, DCELL.white)
  f.rod([0.57, 0.3, -1.81], [-0.57, 0.3, -1.81], 0.07, 0.09, DCELL.white)
  // иллюминаторы по борту
  for (const [z, x] of [[-0.8, 0.79], [-0.2, 0.8], [0.4, 0.76]] as [number, number][])
    for (const sx of [1, -1]) f.box([sx * x, 0.58, z], [0.04, 0.14, 0.14], DCELL.glass)
  // спасательный круг на стенке рубки
  for (const sx of [1, -1]) f.lifering([sx * 0.53, 1.0, -0.55], "x", 0.13, 0.04, [DCELL.red, DCELL.white])
  // ванты от концов реи к бортам, штаг от топа к форштевню
  for (const sx of [1, -1]) f.rod([sx * 0.33, 2.15, 0.25], [sx * 0.76, 0.95, 0.05], 0.035, 0.035, DCELL.rope)
  f.rod([0, 2.5, 0.27], [0, 1.2, 1.8], 0.035, 0.035, DCELL.rope)
  // бак: ящики и бочка
  cargoOn(f, 0.73, [[0.26, 0.78, 0.28], [0.22, 1.08, 0.2]], [[-0.27, 0.64]])
  return geometryOf(f.at.to)
}

/** Геометрия шхуны: корпус, мачты и реи — в материале корпуса (палитра пака, UV — в центр клетки),
 *  паруса — отдельно (свой светлый материал с лёгким свечением: силуэт читается и вне луча). Плоские
 *  грани; строится раз на все шхуны — два draw на корабль. */
const schoonerGeometry = (): { hull: Geometry; sails: Geometry } => {
  const f = faceKit()
  const hullBuf = f.at.to
  const sails = newBuf()
  const { box, quad, tri } = f
  const half: [number, number][] = [[0.75, -3], [0.95, -2], [0.95, 0.5], [0.75, 2], [0.35, 2.9], [0, 3.4]]
  f.hull(half, 0.9, CELL)
  box([0, 1.2, -2.05], [1.05, 0.6, 1.3], CELL.cabin)
  // детали: планширь, ватерлиния, иллюминаторы, окна каюты, круг на корме каюты, ванты, груз
  f.gunwale(half, 0.9, DCELL.cap)
  f.belt(half, 0.9, 0.1, 0.22, DCELL.white)
  f.portholes(half, 0.9, 0.45, [-1.6, -0.95, -0.25, 0.45, 1.15], DCELL.glass)
  for (const z of [-2.4, -1.7])
    for (const sx of [1, -1]) box([sx * 0.535, 1.27, z], [0.03, 0.2, 0.3], DCELL.glass)
  box([0, 1.27, -1.395], [0.5, 0.18, 0.03], DCELL.glass)
  box([0, 1.53, -2.05], [1.15, 0.06, 1.4], DCELL.dark)
  f.lifering([0, 1.2, -2.75], "z", 0.15, 0.045, [DCELL.red, DCELL.white])
  for (const m of [SCH.fore, SCH.main])
    for (const sx of [1, -1]) f.rod([0, m.top - 0.3, m.z], [sx * 0.93, 0.95, m.z - 0.4], 0.04, 0.04, DCELL.rope)
  f.rod([0, SCH.main.top - 0.1, SCH.main.z], [0, SCH.fore.top - 0.1, SCH.fore.z], 0.04, 0.04, DCELL.rope)
  cargoOn(f, 0.9, [[0.42, 0.25, 0.34], [0.36, -0.12, 0.26], [-0.4, 2.1, 0.3]], [[-0.42, 0.15], [-0.4, -0.2]])
  for (const m of [SCH.fore, SCH.main]) {
    box([0, (0.9 + m.top) / 2, m.z], [0.14, m.top - 0.9, 0.14], CELL.wood)
    // прямые паруса: трапеция поперёк корпуса с «пузом» вперёд (середина выдвинута) — тени по ветру
    for (const [y0, y1, w0, w1] of m.sails) {
      const z = m.z + 0.1
      const belly = 0.32
      const L0: V3 = [-w0, y0, z], L1: V3 = [-w1, y1, z]
      const R0: V3 = [w0, y0, z], R1: V3 = [w1, y1, z]
      const C0: V3 = [0, y0, z + belly], C1: V3 = [0, y1, z + belly * 0.6]
      f.at.to = sails
      quad(L0, C0, C1, L1, CELL.sail)
      quad(C0, R0, R1, C1, CELL.sail)
      f.at.to = hullBuf
      // рей
      box([0, y1 + 0.04, z - 0.02], [w1 * 2 + 0.3, 0.08, 0.08], CELL.wood)
    }
  }
  box([0, 1.05, 3.9], [0.1, 0.1, 1.6], CELL.wood)
  // кливер: от топа фок-мачты к концу бушприта
  f.at.to = sails
  tri([0, SCH.fore.top - 0.1, SCH.fore.z + 0.1], [0, 1.1, 4.6], [0, 1.15, 2.7], CELL.sail)
  return { hull: geometryOf(hullBuf), sails: geometryOf(sails) }
}

/** Пароходик (до масштаба, нос — +z): корпус 1,9 × 5,3 м, белая надстройка с рубкой и жёлтыми окнами,
 *  толстая труба в цветной полосе с чёрным верхом (цвет полосы — облик, `PAINTS.steamer`), мачта у носа
 *  с фонарём. Дым — шары над трубой (`Rig.smoke`, `drawBoat`). Силуэт ниже шхуны и шире лодки. */
const STM = {
  length: 5.3,
  lantern: [0, 3.15, 1.55] as V3,
  flag: [0, 1.95, -2.25] as V3,
  side: [0.85, 1.35, 0.45] as V3,
  /** Верх трубы — оттуда идёт дым. */
  funnel: [0, 2.75, -0.75] as V3,
  stern: 2.4,
  bow: 2.6,
  size: 1.8,
  dockSize: 0.66,
}

/** Клетки палитры для граней пароходика: корпус и полоса — как у шхуны, надстройка белая, окна тёплые,
 *  труба — клетка красного (её перекрашивает облик), верх трубы чёрный. */
const SCELL = { hull: [0, 2], stripe: [7, 2], deck: [0, 0], wood: [2, 0], cabin: [0, 1], window: [5, 2], funnel: [1, 1], soot: [3, 3] } as const

const steamerGeometry = (): Geometry => {
  const f = faceKit()
  const { box, prism } = f
  const half: [number, number][] = [[0.8, -2.4], [0.95, -1.6], [0.95, 0.8], [0.7, 1.9], [0.3, 2.5], [0, 2.85]]
  f.hull(half, 0.85, SCELL)
  // детали: планширь, ватерлиния, иллюминаторы, шлюпки на крыше надстройки, круги на рубке,
  // леер на корме, ящики и бочка на баке
  f.gunwale(half, 0.85, DCELL.cap)
  f.belt(half, 0.85, 0.1, 0.22, DCELL.white)
  f.portholes(half, 0.85, 0.42, [-2.0, -1.4, -0.8, -0.2, 0.4, 1.0], DCELL.glass)
  for (const sx of [1, -1]) {
    // шлюпка: белый корпус с оранжевым тентом, на шлюпбалках
    box([sx * 0.5, 1.78, -1.2], [0.28, 0.16, 0.6], DCELL.white)
    box([sx * 0.5, 1.89, -1.2], [0.22, 0.06, 0.5], DCELL.orange)
    for (const z of [-1.45, -0.95]) box([sx * 0.62, 1.8, z], [0.04, 0.3, 0.04], DCELL.dark)
    f.lifering([sx * 0.52, 1.92, 0.3], "x", 0.12, 0.04, [DCELL.deepRed, DCELL.white])
  }
  // леер вокруг кормы: стойки и поручень
  const aft: V3[] = [[0.72, 1.2, -1.55], [0.75, 1.2, -2.05], [0.6, 1.2, -2.35]]
  f.rail(aft, 0.04, 0.04, DCELL.cap)
  f.rod([0.6, 1.2, -2.35], [-0.6, 1.2, -2.35], 0.04, 0.04, DCELL.cap)
  for (const [x, , z] of aft) for (const sx of [1, -1]) f.rod([sx * x, 0.85, z], [sx * x, 1.2, z], 0.035, 0.035, DCELL.cap)
  cargoOn(f, 0.85, [[0.32, 1.05, 0.3], [0.3, 0.8, 0.22]], [[-0.32, 0.95]])
  // надстройка и рубка
  box([0, 1.25, -0.45], [1.35, 0.8, 2.1], SCELL.cabin)
  box([0, 1.95, 0.15], [1.0, 0.6, 0.85], SCELL.cabin)
  box([0, 2.28, 0.15], [1.15, 0.06, 1.0], SCELL.soot)
  // окна по бортам и вперёд из рубки
  for (const z of [-1.15, -0.55, 0.05])
    for (const x of [-0.69, 0.69]) box([x, 1.32, z], [0.03, 0.2, 0.3], SCELL.window)
  box([0, 2.0, 0.59], [0.7, 0.18, 0.03], SCELL.window)
  // труба: цветная полоса и чёрный верх
  prism([0, 2.0, -0.75], 0.32, 1.1, 8, SCELL.funnel, SCELL.funnel)
  prism([0, 2.65, -0.75], 0.34, 0.2, 8, SCELL.soot, SCELL.soot)
  // мачта у носа и флагшток на корме
  box([0, 2.05, 1.55], [0.09, 2.3, 0.09], SCELL.wood)
  box([0, 1.4, -2.25], [0.06, 1.1, 0.06], SCELL.wood)
  return geometryOf(f.at.to)
}

/** Ход по типу: у лодки — `SHIP`, у шхуны — `SCHOONER` (медленнее, шире поворот, тяжелее дрейф), у
 *  пароходика — `STEAMER` (свой ход: без луча идёт прямо, течение почти не сносит). */
const HANDLING = {
  fishing: { ...SHIP, accel: 2, current: 1, wander: 1, warnSlow: 1 },
  cargo: { ...SCHOONER, wander: 1, warnSlow: 1 },
  steamer: STEAMER,
} satisfies Record<ShipKind, { speed: number; drift: number; turnRate: number; accel: number; current: number; memory: number; hitRadius: number; warnRadius: number; wander: number; warnSlow: number }>

/** Корпус по типу (м до масштаба): масштаб на заливе и у причала, длина, корма (кильватер) и форштевень
 *  (бурун), фонарь, флажок, ходовой огонь левого борта, верх силуэта (`marks`), крупность огней
 *  (`light`), ширина следа и буруна, есть ли ходовые огни бортов (у парусника — нет). */
const BODY = {
  fishing: { size: BOAT.size, dockSize: BOAT.dockSize, length: 3.69, stern: RIG.stern, bow: RIG.bow, lantern: RIG.lantern, flag: RIG.flag, side: RIG.side, mast: 2.4, light: 1, wake: 1, bowK: 1, run: true },
  cargo: { size: SCH.size, dockSize: SCH.dockSize, length: SCH.length, stern: SCH.stern, bow: SCH.bow, lantern: SCH.lantern, flag: SCH.flag, side: SCH.side, mast: 4.6, light: 1.3, wake: 1.25, bowK: 1.2, run: false },
  steamer: { size: STM.size, dockSize: STM.dockSize, length: STM.length, stern: STM.stern, bow: STM.bow, lantern: STM.lantern, flag: STM.flag, side: STM.side, mast: 3.1, light: 1.15, wake: 1.15, bowK: 1.1, run: true },
} satisfies Record<ShipKind, { size: number; dockSize: number; length: number; stern: number; bow: number; lantern: V3; flag: V3; side: V3; mast: number; light: number; wake: number; bowK: number; run: boolean }>

/** Облик (по сиду и номеру корабля): клетки палитры, которые перекрашивает каждый вариант, — у лодки
 *  борт (клетка 11) и рубка (13), у шхуны полоса борта (23) и каюта (24), у пароходика полоса трубы (9) и
 *  полоса борта (23); у шхуны ещё цвет парусов. Корпус везде тёмный — силуэт читается на светлой воде. */
const PAINTS: Record<ShipKind, Record<number, string>[]> = {
  fishing: [
    {},
    { 11: "#24463a", 13: "#e8d9a8" },
    { 11: "#4a2230", 13: "#e8b83a" },
    { 11: "#2c4a6a", 13: "#e8e2d6" },
  ],
  cargo: [
    {},
    { 23: "#b8402e", 24: "#e8d9a8" },
    { 23: "#e8b83a", 24: "#4f7a5a" },
    { 23: "#3f8f8a", 24: "#e3e0d4" },
  ],
  steamer: [
    {},
    { 9: "#e8b83a", 23: "#b8402e" },
    { 9: "#3f6f9a", 23: "#e8b83a" },
    { 9: "#e3e0d4", 23: "#3f8f8a" },
  ],
}
/** Паруса шхуны по облику (номер — как в `PAINTS.cargo`): светлое полотно, охра, терракота, небелёный лён. */
const SAILS = ["#f4ead2", "#ead7a4", "#e2b498", "#f1e6c8"]
/** × — разброс размера корпуса (± доля): одинаковые лодки не стоят «клонами». */
const SIZE_SPREAD = 0.07

/** Что уже записано в узлы лодки (пишем только при перемене); `NaN` / `""` — ещё ничего. */
type Seen = { on: number; glow: number; look: string; run: number; rs: number; scale: number; ls: number; gs: number; flare: number; ring: number }
/** Узлы лодки из пула: модель, фонарь с ореолом, флажок, ходовые огни бортов (красный левый, зелёный правый). */
type Rig = {
  kind: ShipKind; node: Node; lantern: Mesh; glow: Mesh; halo: Mesh; flare: Mesh; flag: Mesh; port: Mesh; star: Mesh
  /** Шары дыма над трубой (у пароходика; у остальных пусто). */
  smoke: Mesh[]
  /** Облик: материал корпуса (и парусов у шхуны). */
  paint: (hull: Material, sail: Material) => void
  seen: Seen
}

/** Дым пароходика: шары над трубой поднимаются и уходят за корму, растут и тают (масштаб, без своей
 *  прозрачности — один материал на все); в луче пыхтит чаще (машина на ходу), у причала — редко и тонко. */
const SMOKE = {
  puffs: 8,
  /** Гц — сколько раз в секунду проходит вся цепочка шаров: без луча, в луче, у причала. */
  rate: 0.22,
  rateLit: 0.42,
  rateDock: 0.12,
  /** м до масштаба: подъём и снос за корму за жизнь шара, радиус в начале и в конце. */
  rise: 2.0,
  back: 2.6,
  r0: 0.35,
  r1: 1.0,
  color: "#cdd6e4a0",
}
/** Шлюпка из пула: корпус, огонёк и вёсла (вёсла досаживаются, когда загрузится модель). */
type Life = { node: Node; oars: Node[] }
/** Всплеск крушения из пула: искра, два кольца пены (у каждого свой материал) и капли. */
type Splash = { flash: Mesh; ring: Mesh; ring2: Mesh; drops: Mesh[] }

/** Сколько узлов собрать заранее (`onAttach`): лодок на заливе и у причала (3 в пути + 4 у причала +
 *  уходящий + тонущие), шлюпок и всплесков одновременно. Не хватило — пул дорастает посреди ночи. */
const POOL = { boats: 10, schooners: 2, steamers: 2, lifeboats: 3, splashes: 3 }

const unseen = (): Seen => ({ on: NaN, glow: NaN, look: "", run: NaN, rs: NaN, scale: NaN, ls: NaN, gs: NaN, flare: NaN, ring: NaN })

/** Луч-«вспых» сигнала: две скрещённые вертикальные плоскости (видно с любого курса лодки, без поворота
 *  к камере), низ — у фонаря. u — поперёк, v — вверх (0 у фонаря). */
const flareGeometry = (): Geometry => {
  const w = BOAT.flareW / 2, h = BOAT.flareH
  return new Geometry(
    new Float32Array([-w, 0, 0, w, 0, 0, w, h, 0, -w, h, 0, 0, 0, -w, 0, 0, w, 0, h, w, 0, h, -w]),
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0]),
    new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
    new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]),
  )
}

/** Текстура луча: яркое узкое ядро и мягкий ореол поперёк, к верху тает; у самого фонаря — светлое пятно. */
const flareTexture = (): Texture => {
  const W = 32, H = 64
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W - 0.5
      const v = 1 - (j + 0.5) / H // на desktop v = 0 — последний ряд данных: ряд 0 — верх луча
      const core = Math.exp(-Math.pow(u / 0.06, 2))
      const soft = 0.45 * Math.exp(-Math.pow(u / 0.2, 2))
      const up = Math.pow(1 - v, 1.6)
      const base = Math.exp(-Math.pow(v / 0.08, 2)) * Math.exp(-Math.pow(u / 0.3, 2))
      const k = (j * W + i) * 4
      px[k] = 255
      px[k + 1] = 244
      px[k + 2] = 214
      // крайние ряды пустые: текстура повторяется, яркий низ иначе просвечивал полоской над лучом
      const edge = j === 0 || j === H - 1 ? 0 : 1
      px[k + 3] = Math.round(255 * edge * Math.min(1, (core + soft) * up + 0.6 * base))
    }
  return Texture.fromPixels(W, H, px)
}

/** Ореол вспышки (плоскость к камере): белое горячее ядро, тёплый оранжевый ореол, край сходит в ноль —
 *  читается как огонь, а не шар. Цвет — в текстуре, материал только гасит прозрачность. */
const glowTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const d = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      const core = Math.exp(-Math.pow(d / 0.2, 2))
      const halo = 0.85 * Math.exp(-Math.pow(d / 0.5, 2))
      const hot = core / Math.max(1e-3, core + halo) // 1 — ядро, 0 — ореол
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = Math.round(176 + 76 * hot)
      px[k + 2] = Math.round(84 + 150 * hot)
      px[k + 3] = d >= 1 ? 0 : Math.round(255 * Math.min(1, core + halo) * (1 - d * d))
    }
  return Texture.fromPixels(N, N, px)
}

/** Луч вспышки (по длине цилиндра): светлый в середине, гаснет к обоим концам — без «ствола». */
const rayTexture = (): Texture => {
  const W = 4, H = 64
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const v = (j + 0.5) / H
      const k = (j * W + i) * 4
      px[k] = 255
      px[k + 1] = 214
      px[k + 2] = 150
      const edge = j === 0 || j === H - 1 ? 0 : 1
      px[k + 3] = Math.round(255 * edge * Math.pow(Math.sin(Math.PI * v), 1.5))
    }
  return Texture.fromPixels(W, H, px)
}

/** Кольцо сигнала: тонкий светлый обод с мягким краем и слабым свечением внутрь (плоскость к камере);
 *  середина пустая — фонарь и лодку не закрывает. */
const ringTexture = (): Texture => {
  const N = 128
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const d = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      const rim = Math.exp(-Math.pow((d - 0.86) / 0.06, 2))
      const inner = d < 0.86 ? 0.1 * Math.pow(d / 0.86, 4) : 0
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 240
      px[k + 2] = 205
      px[k + 3] = Math.round(255 * Math.min(1, d >= 1 ? 0 : rim + inner))
    }
  return Texture.fromPixels(N, N, px)
}

type Boat = {
  info: ShipInfo
  /** Узлы — пока лодку видно; утонувшая и ушедшая с причала возвращает их в пул (`null`). */
  rig: Rig | null
  x: number
  z: number
  /** Курс, рад: направление (sin h, cos h) по (x, z); 0 — к берегу (+z). */
  h: number
  speed: number
  /** Курс при появлении: по нему корабль нарисован позади, пока идёт из-за горизонта (`ARRIVE`). */
  h0: number
  /** Нарисованный корабль (`GLIDE`): место и курс, их скорости — догоняют `x`, `z`, `h`. */
  gx: number
  gz: number
  gvx: number
  gvz: number
  gh: number
  gw: number
  /** × — размер корпуса по облику (1 ± `SIZE_SPREAD`). */
  vary: number
  /** 0…1 — фаза дыма из трубы (пароходик). */
  puff: number
  /** с — сколько ещё держит курс к пятну после выхода из луча. */
  memory: number
  callIn: number
  wanderPhase: number
  /** Скалы, о которых уже гудел (до отхода от каждой). */
  warned: Set<number>
  /** с — сколько прошло после крушения. */
  sunk: number
  /** с — сколько на заливе (к `ARRIVE.time` — пришёл из-за горизонта). */
  age: number
  /** Место: `DOCK_SLOTS` в гавани, дальше — `OUTER` снаружи молов, дальше — якорные `anchorAt` (−1 — не в гавани). */
  berth: number
  /** м — от входа (ворот или точки подхода) до места: по пройденной доле корпус сжимается к `dockSize`. */
  berthFrom: number
  /** К якорной стоянке: 0 — ещё идёт к точке подхода (`ex`, `ez` — мимо молов), 1 — к самому месту. */
  via: number
  /** Шлюпка спущена (её узлы — `lifeboat`, пока она на воде; дошла — вернула в пул). */
  lifeboatSent: boolean
  lifeboat: Life | null
  lifeboatAt: { x: number; z: number }
  /** Шлюпка: 0 — гребёт к воротам, 1 — за воротами к причалу, 2 — дошла (скрыта). */
  lifeboatLeg: number
  /** с потерянным без луча (к `FLASH.signalAfter` — сигнал). */
  lostFor: number
  /** с — сколько ещё мигает сигналом (0 — не просит). */
  signal: number
  /** с — ответили вспышкой: идёт к пятну, даже вне луча. */
  follow: number
  /** с — отклик «понял»: фонарь вспыхивает и ровно горит. */
  ack: number
  /** Всплеск крушения: короткая вспышка и два кольца пены контуром (пока идёт `splash` с). */
  splash: (Splash & { at: { x: number; z: number } }) | null
}

/** z носа у пирса (лицо причала — z −24,25), м между рядами (корма к носу). */
const DOCK = { bow: 0.35, row: 3.8 }
/** Центр места в гавани: `dx` м от середины гавани, ряд `row` от пирса (0 — у пирса), длина корпуса `len` м. */
const harborSpot = (dx: number, row: number, len: number): { x: number; z: number } => ({
  x: GATE.x + dx,
  z: GATE.z + HARBOR.moleLen - 0.25 - DOCK.bow - len / 2 - row * DOCK.row,
})

/** Место лодки пролога (`intro.ts`): у пирса слева, носом к пирсу (курс 0), масштаб `size` — как у
 *  лодок ночи у причала. Корабли ночи его не занимают (в `DOCK_SLOTS` его нет). */
export const HERO_BERTH = { ...harborSpot(-2.65, 0, 3.69 * BOAT.dockSize), size: BOAT.dockSize }
/** Где лодка пролога сейчас (пишет `intro.ts`, пока она в гавани): у неё тоже рябь от корпуса (`RIPPLE`). */
export const heroAt = { on: false, x: 0, z: 0 }

/** Места у причала — по порядку занятия, носом к пирсу (сдвиг по x от середины гавани, ряд от пирса).
 *  Четыре колонки по два ряда, у соседних колонок борт о борт («лагом», зазор ~0,2 м); левое место у пирса
 *  — `HERO_BERTH`. Сначала крайние колонки, потом внутренние у пирса, последними — внутренние у ворот:
 *  путь от ворот к следующему месту идёт по свободной середине и ни на кого не налезает. Лодка 1,6 × 3,5 м
 *  (`dockSize`). Все заняты — якорная стоянка снаружи (`anchorAt`): стоящие никуда не деваются. */
const DOCK_SLOTS: [number, number][] = [[2.65, 0], [-2.65, 1], [2.65, 1], [-0.88, 0], [0.88, 0], [-0.88, 1], [0.88, 1]]

/** Наружные причалы — у наружных боков молов, носом к берегу; заходят не через ворота, а с моря у самого
 *  места: корабль ближе `entryR` м к точке подхода (`ex`, `ez` — перед местом, в открытой воде) встаёт
 *  туда. Места декоративных лодок `harbor-life.ts` (слева у мола z ≈ −28,9, справа z ≈ −26,6) заняты:
 *  слева — борт о борт снаружи от стоящей, справа — у головы мола перед ней. Номера мест — после
 *  `DOCK_SLOTS` (кромки пены, `berth=` в логе). `at` — имя в логе. */
const OUTER: { x: number; z: number; ex: number; ez: number; at: string }[] = [
  { x: HARBOR.x - HARBOR.width / 2 - 6.3, z: HARBOR.z + 3.1, ex: HARBOR.x - HARBOR.width / 2 - 6.6, ez: HARBOR.z - 1.6, at: "mole-left" },
  { x: HARBOR.x + HARBOR.width / 2 + 2.6, z: HARBOR.z + 1.7, ex: HARBOR.x + HARBOR.width / 2 + 3, ez: HARBOR.z - 2.6, at: "mole-right" },
]
/** Номер первой якорной стоянки (`anchorAt`) среди мест `berth`. */
const ANCHOR_BASE = DOCK_SLOTS.length + OUTER.length
/** м — радиус подхода к наружному причалу; пятно ближе `lure` к точке подхода — корабль в луче правит туда. */
const OUTER_ENTRY = { entryR: 2.4, lure: 7 }

/** Ближе этого z к берегу корабль не идёт и не дрейфует (урез `SHORE.z` минус `SHORE.keepOff`), кроме гавани. */
const COAST_Z = SHORE.z - SHORE.keepOff
/** Якорная стоянка, когда места у причала заняты: колонки борт о борт наружу от наружных причалов,
 *  носом к берегу; `k` чётное — слева (от mole-left наружу), нечётное — справа (первая — перед
 *  декоративной лодкой `harbor-life.ts` у правого мола и левее её пути в море на рассвете, дальше — за
 *  этим путём). Идут туда мимо молов — через точку подхода в открытой воде (`ex`, `ez`). Колонок сколько
 *  нужно (номер \`k\` не ограничен; при 20 спасённых — по 5–6 с каждой стороны). */
const anchorAt = (k: number): { x: number; z: number; ex: number; ez: number } => {
  const i = k >> 1
  const left = (k & 1) === 0
  const x = left ? OUTER[0].x - 2.6 * (i + 1) : i === 0 ? HARBOR.x + HARBOR.width / 2 + 4.9 : HARBOR.x + HARBOR.width / 2 + 9.1 + 2.6 * (i - 1)
  const z = left || i > 0 ? HARBOR.z + 3.1 : HARBOR.z + 0.8
  return { x, z, ex: x, ez: HARBOR.z - 2 }
}

/** Рябь у стоящего корпуса: `rings` кольца пены (чуть шире лодки, `scale`) по очереди расходятся от
 *  корпуса до ×`grow` за `period` с и тают, низко над гребнем (`lift` м); проступают, когда лодка
 *  подошла к месту ближе `settle` м. У пустого места колец нет. Пул — `pool` корпусов (≤ 3·pool плоскостей
 *  на ночь, скрытые не рисуются). */
const RIPPLE = {
  scale: [3.3, 1, 5.5] as [number, number, number],
  rings: 3,
  grow: 1.1,
  period: 3.6,
  alpha: 72,
  lift: 0.05,
  settle: 1.5,
  pool: 16,
}
/** Тёплый огонь на мачте у стоящих. */
const DOCK_LANTERN = "#ffc764"

/** Палитра пака (8 × 4 клетки, `CBP_Palette`) с тёмным корпусом: белые борта и мачта — в тёмный
 *  сланец, красный — глубже, окна — тёплый свет. Силуэт лодки тёмный на светлой воде и в пятне луча. */
const BOAT_PALETTE = [
  "#c49a6c", "#9c7a52", "#6b4e33", "#8f8a7e", "#a8a49b", "#8c8a84", "#6e6a63", "#5d5953",
  "#e8e2d6", "#a8261a", "#3f6f9a", "#1e2c44", "#e8b83a", "#e07a2e", "#4f7a5a", "#3f8f8a",
  "#2f3436", "#5a636a", "#8a4a2e", "#c9b27a", "#5c6b5a", "#ffe39a", "#ffc864", "#e3e0d4",
  "#3f7f9a", "#4a6b3a", "#d8c79a", "#1d1f21", "#9a3b2e", "#4a5560", "#262c3a", "#9aa1a6",
]

/** Текстура палитры 64 × 64: клетки 8 px, ряды отражены (4 ряда сверху и они же снизу наоборот) —
 *  верно при любом направлении v на хосте. */
export const paletteTexture = (cells: readonly string[]): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) {
    const band = Math.floor(y / 8)
    const row = band < 4 ? band : 7 - band
    for (let x = 0; x < N; x++) {
      const c = cells[row * 8 + Math.floor(x / 8)]
      const k = (y * N + x) * 4
      px[k] = parseInt(c.slice(1, 3), 16)
      px[k + 1] = parseInt(c.slice(3, 5), 16)
      px[k + 2] = parseInt(c.slice(5, 7), 16)
      px[k + 3] = 255
    }
  }
  return Texture.fromPixels(N, N, px)
}

/** Материал корпуса лодки в палитре `BOAT_PALETTE` — и для лодки пролога (`intro.ts`, #125). */
export const boatHull = (): Material => Material.lit({ map: paletteTexture(BOAT_PALETTE), roughness: 0.85, doubleSided: true })

/** Лодка для пролога (`intro.ts`): масштаб модели и где на ней фонарь на мачте (до масштаба, нос — +z). */
export const BOAT_LOOK = {
  size: BOAT.size,
  lantern: RIG.lantern,
  lanternLit: LOOK.lanternLit,
  lanternDock: DOCK_LANTERN,
  /** Качка на швартовах (°, °, м, рад/с) — как у лодок ночи у причала. */
  moored: { roll: BOAT.mooredRoll, pitch: BOAT.mooredPitch, bob: BOAT.mooredBob, rate: BOAT.mooredRate },
}

/** Последняя записанная прозрачность (0…255) материала: тот же байт — не пишем, строка цвета не
 *  собирается каждый кадр. Пишут только `tint` (база цвета у материала одна). */
const tintSeen = new Map<Material, number>()
const tint = (m: Material, base: string, a: number): void => {
  const q = Math.max(0, Math.min(255, Math.round(a)))
  if (tintSeen.get(m) === q) return
  tintSeen.set(m, q)
  m.color = base + q.toString(16).padStart(2, "0")
}
/** Общий массив для `position`/`eulerAngles`/`scale`: сеттеры узла копируют числа (SDK `Node`), массив не держат. */
const V: [number, number, number] = [0, 0, 0]
const v3 = (x: number, y: number, z: number): [number, number, number] => {
  V[0] = x
  V[1] = y
  V[2] = z
  return V
}
/** Волна под лодкой, шлюпкой, всплеском и вспышкой — один объект; поля забираем сразу после `waveAt`. */
const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }
const rad = (d: number): number => (d * Math.PI) / 180
const deg = (r: number): number => (r * 180) / Math.PI
const wrap = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI
  while (a < -Math.PI) a += 2 * Math.PI
  return a
}

let flareGeo: Geometry | null = null
let ringTex: Texture | null = null

/** Корабль для пула: лодка — модель пака (досаживается, когда загрузится), шхуна и пароходик — свои
 *  меши (`schoonerGeometry`, `steamerGeometry`, общие на тип); фонарь с ореолом на мачте, флажок (в
 *  гавани), ходовые огни, у пароходика — шары дыма над трубой. Нос — по +z. Скрыт, пока не взят. Пулы
 *  по типам раздельные; облик (материал корпуса и парусов) ставит `paint` при взятии. */
const boatRig = (
  kind: ShipKind,
  mats: Record<string, Material>,
  model: Kit,
  geo: { fishing: () => Geometry; schooner: () => { hull: Geometry; sails: Geometry }; steamer: () => Geometry },
): Rig => {
  const node = new Node()
  node.name = "ship"
  node.visible = false
  const B = BODY[kind]
  const at = B.lantern
  // у шхуны огонь чуть крупнее (и масштаб модели меньше): с горизонта видно, что корабль большой
  const lr = B.light
  const lantern = Mesh.sphere({ name: "ship-lantern", radius: 0.2 * lr, position: at, material: mats.lanternLost, castShadows: false })
  const glow = Mesh.sphere({ name: "ship-glow", radius: 0.36 * lr, position: at, material: mats.glowLost, castShadows: false })
  const flare = Mesh.from(flareGeo ??= flareGeometry(), {
    name: "ship-flare",
    material: mats.flare,
    castShadows: false,
  })
  flare.position = at
  flare.visible = false
  // кольцо сигнала — свой материал у каждой лодки: прозрачность по ходу пульса
  const halo = Mesh.plane({
    name: "ship-ring",
    normal: [0, 0, 1],
    material: Material.unlit({ color: LOOK.ring + "00", map: (ringTex ??= ringTexture()), transparent: true, doubleSided: true }),
    castShadows: false,
  })
  halo.position = at
  halo.visible = false
  const flag = Mesh.box({
    name: "ship-flag",
    position: B.flag,
    scale: [0.06, 0.5, 0.95],
    material: mats.flag0,
    castShadows: false,
  })
  flag.visible = false
  // ходовые огни бортов — плоскости к камере (поворачивает `drawBoat`)
  const [sx, sy, sz] = B.side
  const side = (name: string, x: number, mat: Material): Mesh => {
    const m = Mesh.plane({ name, normal: [0, 0, 1], position: [x, sy, sz], scale: RUN.size * lr, material: mat, castShadows: false })
    m.visible = false
    return m
  }
  const port = side("ship-port", sx, mats.runPort)
  const star = side("ship-star", -sx, mats.runStar)
  node.add(lantern, glow, halo, flare, flag, port, star)
  const smoke: Mesh[] = []
  // корпус и паруса: облик меняет их материал при взятии из пула
  const hulls: { setMaterial(m: Material): void }[] = []
  let sails: Mesh | null = null
  let hullMat = mats.hull0
  const meshPart = (m: Mesh) => ({ setMaterial: (x: Material) => void (m.material = x) })
  if (kind === "cargo") {
    const g = geo.schooner()
    const h = Mesh.from(g.hull, { name: "ship-body", material: hullMat, castShadows: false })
    sails = Mesh.from(g.sails, { name: "ship-sails", material: mats.sail0, castShadows: false })
    hulls.push(meshPart(h))
    node.add(h, sails)
  } else if (kind === "steamer") {
    const h = Mesh.from(geo.steamer(), { name: "ship-body", material: hullMat, castShadows: false })
    hulls.push(meshPart(h))
    node.add(h)
    for (let i = 0; i < SMOKE.puffs; i++) {
      const p = Mesh.sphere({ name: "ship-smoke", radius: 0.5, material: mats.smoke, castShadows: false })
      p.visible = false
      smoke.push(p)
      node.add(p)
    }
  } else {
    // детали поверх модели пака — сразу, модель досаживается позже
    const d = Mesh.from(geo.fishing(), { name: "ship-detail", material: hullMat, castShadows: false })
    hulls.push(meshPart(d))
    node.add(d)
    model.use((m) => {
      m.name = "ship-body"
      m.castShadows = false
      for (const part of modelParts(m)) {
        part.setMaterial(hullMat)
        hulls.push(part)
      }
      node.add(m)
    })
  }
  const paint =(hull: Material, sail: Material): void => {
    hullMat = hull
    for (const h of hulls) h.setMaterial(hull)
    if (sails) sails.material = sail
  }
  return { kind, node, lantern, glow, halo, flare, flag, port, star, smoke, paint, seen: unseen() }
}

/** Шлюпка для пула: корпус `rowboat.glb` и вёсла по бортам (гребут — `draw`). Скрыта. */
const lifeRig = (mats: Record<string, Material>, row: Kit, oar: Kit): Life => {
  const node = new Node()
  node.name = "lifeboat"
  node.visible = false
  const life: Life = { node, oars: [] }
  row.use((m) => {
    m.name = "lifeboat-hull"
    m.castShadows = false
    for (const part of modelParts(m)) part.setMaterial(mats.lifeboat)
    node.add(m)
  })
  for (const side of [-1, 1])
    oar.use((m) => {
      m.name = "lifeboat-oar"
      m.castShadows = false
      const pivot = new Node()
      pivot.position = [side * 0.42, 0.42, 0.1]
      m.position = [side * 0.45, -0.12, 0]
      m.scale = [0.6, 0.6, 0.6]
      m.eulerAngles = [20, 90 * side, 0]
      pivot.add(m)
      node.add(pivot)
      life.oars.push(pivot)
    })
  return life
}

/** Всплеск для пула: короткая искра удара (не клякса), два кольца пены контуром и брызги. Скрыт. */
const splashRig = (mats: Record<string, Material>, ringTex: Texture): Splash => {
  const flash = Mesh.sphere({
    name: "wreck-flash",
    radius: 0.35,
    material: Material.unlit({ color: LOOK.splash + "00", transparent: true }),
    castShadows: false,
  })
  const foam = (): Mesh =>
    Mesh.plane({
      name: "wreck-foam",
      normal: [0, 1, 0],
      scale: 3,
      material: Material.unlit({ color: "#ffffff00", map: ringTex, transparent: true }),
      castShadows: false,
    })
  const drops = Array.from({ length: BOAT.drops }, () =>
    Mesh.sphere({ name: "wreck-drop", radius: 0.13, material: mats.drop, castShadows: false }),
  )
  const fx: Splash = { flash, ring: foam(), ring2: foam(), drops }
  hideSplash(fx)
  return fx
}

const hideSplash = (fx: Splash): void => {
  fx.flash.visible = fx.ring.visible = fx.ring2.visible = false
  for (const d of fx.drops) d.visible = false
}

/** 0 у берега … 1 у дальнего края: насколько лодка крупнее к горизонту. */
const farK = (z: number): number => Math.max(0, Math.min(1, (-z - 30) / 45))

/** Лодки на заливе сейчас — для подсказок (`scene/marks.ts`): позиция у воды, масштаб, состояние.
 *  Обновляет `Ships` каждый кадр отрисовки; остальные только читают. */
export const boatsNow: BoatNow[] = []
type BoatNow = {
  id: number
  x: number
  y: number
  z: number
  scale: number
  mast: number
  state: ShipState
  /** Мигает сигналом (просит ответа); где над водой его фонарь, м. */
  signal: boolean
  lantern: number
}
/** Записи `boatsNow` по месту в списке — одни на ночь: каждый кадр переписываются, не создаются.
 *  Читатели держат только числа и id, не сами записи, между кадрами. */
const boatsPool: BoatNow[] = []

/** Место последнего удара о скалу (точка на кромке скалы). Пишет `Ships` перед `ship … wrecked`;
 *  читает сигнальная ракета (`scene/flare.ts`) в слушателе этого события. */
export const lastWreck = { id: 0, x: 0, z: 0 }

/** Спавнит корабли по этапу ночи (`STAGES[].ships` — сколько на заливе одновременно), ведёт их к
 *  пятну, проверяет скалы и ворота. Читает `spot`, `lamp`, `seed`, `stage`, `weather`;
 *  пишет только `fleet`. Подключает `src/boot.ts` после `Bay`. */
export class Ships extends System<"ships"> {
  static after = [Bay]
  private boats: Boat[] = []
  private mats!: Record<string, Material>
  private r: () => number = rng(1)
  private names: string[] = []
  private nextId = 1
  private seed = 0
  /** Сколько кораблей пришло после последней шхуны (`SCHOONER.every`). */
  private sinceCargo = 0
  /** Сколько кораблей пришло после последнего пароходика (`STEAMER.every`). */
  private sinceSteam = 0
  private schGeo: { hull: Geometry; sails: Geometry } | null = null
  private stmGeo: Geometry | null = null
  private fishGeo: Geometry | null = null
  private geo = {
    fishing: (): Geometry => (this.fishGeo ??= fishingGeometry()),
    schooner: (): { hull: Geometry; sails: Geometry } => (this.schGeo ??= schoonerGeometry()),
    steamer: (): Geometry => (this.stmGeo ??= steamerGeometry()),
  }
  private spawnIn = 0
  private t = 0
  private ringTex!: Texture
  private wakes!: Wakes
  /** Носовой бурун и общий прибой сцены — шлепок брызг на гребне (`surf.ts`). */
  private bows!: Bows
  private surf!: Surf
  private boatKit!: Kit
  private rowKit!: Kit
  private oarKit!: Kit
  /** Рябь у стоящих (`RIPPLE`): по `rings` колец на корпус, на ночь не пересоздаются; занятые за кадр. */
  private ripples: Mesh[] = []
  private rippleUsed = 0
  /** Свободные узлы пулов: спавн, крушение и шлюпка посреди ночи не создают ни мешей, ни материалов. */
  private freeRigs: Record<ShipKind, Rig[]> = { fishing: [], cargo: [], steamer: [] }
  /** Облик: материалы корпуса по типу и варианту (`PAINTS`), паруса шхуны (`SAILS`). */
  private hulls!: Record<ShipKind, Material[]>
  private sails: Material[] = []
  private freeLives: Life[] = []
  private freeSplashes: Splash[] = []
  /** Вспышка в ответ на тап: одни узлы на ночь, прячутся между вспышками. */
  private fx!: { burst: Mesh; ring: Mesh; ray: Mesh; light: Light }
  private fxNodes: (Mesh | Light)[] = []
  /** Сколько кораблей держать на заливе — по этапу (`STAGES[].ships`), пересчёт только при смене этапа. */
  private wantStage: unknown = undefined
  private wantShips = 0
  /** с — сколько осталось вспышке (0 — нет); где она; сим-время последней (`FLASH.cooldown`). */
  private flashT = 0
  private flashAt = { x: 0, z: 0, hit: true }
  private lastFlash = -1e9

  protected onAttach(): void {
    this.mats = {
      lanternLost: Material.unlit({ color: LOOK.lanternLost }),
      lanternLit: Material.unlit({ color: LOOK.lanternLit }),
      lanternDock: Material.unlit({ color: DOCK_LANTERN }),
      glowLost: Material.unlit({ color: LOOK.glowLost, transparent: true }),
      glowLit: Material.unlit({ color: LOOK.glowLit, transparent: true }),
      drop: Material.unlit({ color: LOOK.splash }),
      smoke: Material.unlit({ color: SMOKE.color, transparent: true, depthWrite: false }),
      lifeboat: Material.lit({ color: LOOK.lifeboat, roughness: 0.9 }),
      lanternSignal: Material.unlit({ color: LOOK.lanternSignal }),
      glowSignal: Material.unlit({ color: LOOK.glowSignal, transparent: true }),
      flare: Material.unlit({ color: LOOK.flare, map: flareTexture(), transparent: true, doubleSided: true }),
      runPort: Material.unlit({ color: RUN.port, map: (runTex ??= lightTexture()), transparent: true, doubleSided: true }),
      runStar: Material.unlit({ color: RUN.star, map: (runTex ??= lightTexture()), transparent: true, doubleSided: true }),
    }
    LOOK.flags.forEach((c, i) => (this.mats["flag" + i] = Material.unlit({ color: c })))
    const paintMat = (over: Record<number, string>): Material =>
      Material.lit({ map: paletteTexture(BOAT_PALETTE.map((c, i) => over[i] ?? c)), roughness: 0.85, doubleSided: true })
    this.hulls = { fishing: PAINTS.fishing.map(paintMat), cargo: PAINTS.cargo.map(paintMat), steamer: PAINTS.steamer.map(paintMat) }
    this.sails = SAILS.map((c) => Material.lit({ color: c, roughness: 0.9, emissive: LOOK.sailGlow, doubleSided: true }))
    this.mats.hull0 = this.hulls.fishing[0]
    this.mats.sail0 = this.sails[0]
    this.boatKit = kit(Model.load(asset("../../assets/models/fishing_boat.glb")))
    this.rowKit = kit(Model.load(asset("../../assets/models/rowboat.glb")))
    this.oarKit = kit(Model.load(asset("../../assets/models/oar.glb")))
    this.ringTex = foamTexture(0.22)
    this.wakes = new Wakes(this.scene)
    this.bows = new Bows(this.scene)
    this.surf = surfOf(this.scene)
    for (let i = 0; i < POOL.boats; i++) this.freeRigs.fishing.push(this.newRig("fishing"))
    for (let i = 0; i < POOL.schooners; i++) this.freeRigs.cargo.push(this.newRig("cargo"))
    for (let i = 0; i < POOL.steamers; i++) this.freeRigs.steamer.push(this.newRig("steamer"))
    for (let i = 0; i < POOL.lifeboats; i++) this.freeLives.push(this.newLife())
    for (let i = 0; i < POOL.splashes; i++) this.freeSplashes.push(this.newSplash())
    this.buildRipples()
    // вспышка — свет, не тело: цвет в текстурах (ядро белое, ореол тёплый), материал гасит прозрачность
    const fxMat = (map: Texture): Material =>
      Material.unlit({ color: "#ffffff00", map, transparent: true, doubleSided: true, depthWrite: false })
    this.fx = {
      burst: Mesh.plane({ name: "flash-burst", normal: [0, 0, 1], material: fxMat(glowTexture()), castShadows: false }),
      ring: Mesh.plane({
        name: "flash-ring",
        normal: [0, 1, 0],
        material: Material.unlit({ color: "#ffffff00", map: this.ringTex, transparent: true }),
        castShadows: false,
      }),
      ray: Mesh.cylinder({ name: "flash-ray", radius: 0.5, edges: 6, material: fxMat(rayTexture()), castShadows: false }),
      light: Light.point({ color: LOOK.flash, intensity: 0, range: 30 }),
    }
    this.fxNodes = Object.values(this.fx)
    for (const n of this.fxNodes) {
      n.visible = false
      this.scene.add(n)
    }
    bus.on("night", (s) => this.reset(s))
    bus.on("tap", (at) => this.onTap(at))
    // утро: фонарь гаснет — кто ещё в море, сам идёт в гавань (`simulate`, `daylight`)
    bus.on("stage", (s) => {
      if (s !== "dawn") return
      let n = 0
      for (const b of this.boats) if (b.info.state === "lost" || b.info.state === "lit") n++
      evt("morning", "home=" + n)
    })
    // рассвет: кто не дошёл и не разбит — переждал шторм (`waited`)
    bus.on("dawn", () => {
      let changed = false
      for (const b of this.boats)
        if (b.info.state === "lost" || b.info.state === "lit") {
          this.setState(b, "waited", false)
          changed = true
        }
      if (changed) this.publish()
    })
  }

  /** Новая ночь: убрать все лодки, имена и появления — по сиду. */
  private reset(s: number): void {
    for (const b of this.boats) this.removeBoat(b)
    this.boats = []
    this.r = rng(s * 104729 + 17)
    // имена — по сиду, перемешаны заранее: в одной ночи не повторяются (сверх списка — «Чайка 2»)
    const nr = rng(s * 7907 + 29)
    this.names = [...NAMES]
    for (let i = this.names.length - 1; i > 0; i--) {
      const j = Math.floor(nr() * (i + 1))
      ;[this.names[i], this.names[j]] = [this.names[j], this.names[i]]
    }
    this.nextId = 1
    this.seed = s
    this.sinceCargo = SCHOONER.every - 3
    // первый пароходик — 2-й или 3-й корабль с дождя
    this.sinceSteam = STEAMER.every - 2
    this.spawnIn = 0
    this.t = 0
    this.flashT = 0
    this.lastFlash = -1e9
    this.wakes.clear()
    this.bows.clear()
    fleet.value = []
  }

  private newRig(kind: ShipKind): Rig {
    const r = boatRig(kind, this.mats, this.boatKit, this.geo)
    this.scene.add(r.node)
    return r
  }

  private newLife(): Life {
    const l = lifeRig(this.mats, this.rowKit, this.oarKit)
    this.scene.add(l.node)
    return l
  }

  private newSplash(): Splash {
    const fx = splashRig(this.mats, this.ringTex)
    this.scene.add(fx.flash, fx.ring, fx.ring2, ...fx.drops)
    return fx
  }

  /** Облик корабля `id`: вариант окраски и размер — своим хешем от сида и номера, не `this.r()`
   *  (места, курсы и зовы по сиду — прежние). */
  private lookOf(id: number): { paint: number; vary: number } {
    const h = rng(this.seed * 6007 + id * 31337 + 5)
    const paint = Math.floor(h() * PAINTS.fishing.length)
    return { paint, vary: 1 + SIZE_SPREAD * (2 * h() - 1) }
  }

  /** Лодка из пула под корабль `id`: имя узла, флажок по id, облик; огни, масштаб и след — заново (`draw`). */
  private takeRig(id: number, kind: ShipKind, paint: number): Rig {
    const r = this.freeRigs[kind].pop() ?? this.newRig(kind)
    r.node.name = "ship-" + id
    r.flag.material = this.mats["flag" + (id % LOOK.flags.length)]
    const hulls = this.hulls[kind]
    r.paint(hulls[paint % hulls.length], this.sails[paint % this.sails.length])
    r.seen = unseen()
    r.node.visible = true
    return r
  }

  /** Узлы лодки — в пул (утонула, ушла с причала, новая ночь): скрыты, флажок и след убраны. Крен,
   *  осадку, масштаб, материал и мигание фонаря прежней лодки `draw` перепишет при взятии (`unseen`). */
  private dropRig(b: Boat): void {
    const r = b.rig
    if (!r) return
    r.node.visible = false
    r.flag.visible = false
    r.port.visible = false
    r.star.visible = false
    r.flare.visible = false
    r.halo.visible = false
    for (const p of r.smoke) p.visible = false
    this.freeRigs[r.kind].push(r)
    b.rig = null
  }

  private dropLife(b: Boat): void {
    if (!b.lifeboat) return
    b.lifeboat.node.visible = false
    this.freeLives.push(b.lifeboat)
    b.lifeboat = null
  }

  private removeBoat(b: Boat): void {
    this.dropRig(b)
    this.dropLife(b)
    this.removeSplash(b)
  }

  private removeSplash(b: Boat): void {
    if (!b.splash) return
    const { flash, ring, ring2, drops } = b.splash
    const fx: Splash = { flash, ring, ring2, drops }
    hideSplash(fx)
    this.freeSplashes.push(fx)
    b.splash = null
  }

  private publish(): void {
    fleet.value = this.boats.map((b) => ({ ...b.info }))
  }

  private setState(b: Boat, next: ShipState, publish = true): void {
    const prev = b.info.state
    if (prev === next) return
    if (prev === "lit" && next === "lost") b.info.lostTimes += 1
    b.info.state = next
    // в гавани — ещё ход у ворот: шхуна входит заметно медленнее лодки; где встал
    const v = next === "docked" ? ["v=" + b.speed.toFixed(1), "at=" + (b.berth < DOCK_SLOTS.length ? "harbor" : b.berth < ANCHOR_BASE ? OUTER[b.berth - DOCK_SLOTS.length].at : "anchor")] : []
    evt("ship", b.info.id, next, "x=" + b.x.toFixed(1), "z=" + b.z.toFixed(1), ...v)
    if (publish) this.publish()
    bus.emit("ship", b.info.id, next, prev)
  }

  /** Новый корабль у горизонта: место, курс к берегу и имя — по сиду. */
  private spawn(): void {
    const r = this.r
    const id = this.nextId++
    void r() // здесь раньше выбиралось имя: место и курс появления по сиду — прежние (путь `guide`)
    const n = this.names.length
    const name = this.names[(id - 1) % n] + (id > n ? " " + (Math.floor((id - 1) / n) + 1) : "")
    // у горизонта, не прямо у скалы (у неё нужно время, чтобы успеть посветить)
    const z = BAY.far + 1
    let x = 0
    for (let i = 0; i < 12; i++) {
      x = BAY.left + 6 + r() * (BAY.right - BAY.left - 12)
      const sinking = this.boats.filter((o) => o.info.state === "wrecked" && o.sunk < BOAT.sink)
      if (
        rocks.every((rk) => Math.hypot(rk.x - x, rk.z - z) > rk.r + SHIP.warnRadius + 3) &&
        sinking.every((o) => Math.abs(o.x - x) > BOAT.wreckColumn)
      )
        break
    }
    const tx = -14 + r() * 28
    const h = Math.atan2(tx - x, BAY.near - z)
    const kind = this.kindOf(id)
    const look = this.lookOf(id)
    const info: ShipInfo = { id, name, kind, state: "lost", lostTimes: 0 }
    const b: Boat = {
      info, rig: this.takeRig(id, kind, look.paint), x, z, h,
      h0: h,
      gx: x,
      gz: z,
      gvx: Math.sin(h) * HANDLING[kind].drift,
      gvz: Math.cos(h) * HANDLING[kind].drift,
      gh: h,
      gw: 0,
      speed: HANDLING[kind].drift,
      vary: look.vary,
      puff: (id * 0.13) % 1,
      memory: 0,
      callIn: BOAT.callGap * 0.5 + r() * BOAT.callJitter,
      wanderPhase: r() * 10,
      warned: new Set(),
      sunk: 0,
      age: 0,
      berth: -1,
      berthFrom: 0,
      via: 1,
      lifeboatSent: false,
      lifeboat: null,
      lifeboatAt: { x, z },
      lifeboatLeg: 0,
      lostFor: 0,
      signal: 0,
      follow: 0,
      ack: 0,
      splash: null,
    }
    this.boats.push(b)
    evt("ship", id, "lost", "x=" + x.toFixed(1), "z=" + z.toFixed(1), "name=" + name.replace(/ /g, "_"), "kind=" + kind)
    this.publish()
    bus.emit("ship", id, "lost", null)
  }

  /** Тип нового корабля: шхуна — не раньше этапа `SCHOONER.from`, каждая `every`-я (50 %) или
   *  `every + 1`-я после прошлой шхуны (первая — 3-я или 4-я с тумана). Своим хешем от сида и номера, не `this.r()`: места, курсы и зовы
   *  лодок по сиду — прежние. */
  private kindOf(id: number): ShipKind {
    const order = STAGES.map((st) => st.stage)
    // до тумана не считаем: первая шхуна — 3-й или 4-й корабль с тумана, не первый же
    if (order.indexOf(stage.value) < order.indexOf(SCHOONER.from)) return "fishing"
    this.sinceCargo++
    const coin = rng(this.seed * 7349 + id * 92821 + 92)() < 0.5
    if ((this.sinceCargo > SCHOONER.every || (this.sinceCargo === SCHOONER.every && coin))) {
      this.sinceCargo = 0
      return "cargo"
    }
    // пароходик — с дождя, так же через счёт после прошлого (шхуна в очереди первой)
    if (order.indexOf(stage.value) < order.indexOf(STEAMER.from)) return "fishing"
    this.sinceSteam++
    const coin2 = rng(this.seed * 4481 + id * 70001 + 31)() < 0.5
    if (this.sinceSteam > STEAMER.every || (this.sinceSteam === STEAMER.every && coin2)) {
      this.sinceSteam = 0
      return "steamer"
    }
    return "fishing"
  }

  update(): void {
    const ph = phase.value
    if (ph !== "night" && ph !== "dawn") return
    let dt = clock.dt
    while (dt > 1e-6) {
      const step = Math.min(dt, BOAT.step)
      dt -= step
      this.simulate(step, ph === "night")
    }
    this.draw()
  }

  /** Шаг симуляции: появления, состояния, руление. `live` — идёт ночь (на рассвете только гавань и обломки). */
  private simulate(dt: number, live: boolean): void {
    this.t += dt
    this.flashT = Math.max(0, this.flashT - dt)
    if (live) {
      const sv = stage.value
      if (sv !== this.wantStage) {
        this.wantStage = sv
        this.wantShips = STAGES.find((s) => s.stage === sv)?.ships ?? 0
      }
      const want = this.wantShips
      let active = 0
      for (let i = 0; i < this.boats.length; i++) {
        const st = this.boats[i].info.state
        if (st === "lost" || st === "lit") active++
      }
      this.spawnIn -= dt
      if (active < want && this.spawnIn <= 0) {
        this.spawn()
        this.spawnIn = BOAT.spawnGap + this.r() * BOAT.spawnJitter
      }
    }
    const s = spot.value
    const R = beamRadius(lamp.value, glass.value)
    const cur = weather.value.current
    let changed = false
    for (let bi = 0; bi < this.boats.length; bi++) {
      const b = this.boats[bi]
      const st = b.info.state
      b.age += dt
      if (st === "wrecked") {
        this.wreckStep(b, dt)
        continue
      }
      if (st === "docked") {
        this.harborStep(b, dt)
        continue
      }
      if (st === "waited" || !live) continue

      const H = HANDLING[b.info.kind]
      // в луче: пятно рядом — держит курс на него ещё `memory` с после выхода
      // утро (этап `dawn`): фонарь погас, но гавань видна — каждый сам правит к воротам
      const morning = daylight.value
      const inBeam = !morning && Math.hypot(b.x - s.x, b.z - s.z) < R
      // ответили вспышкой — идёт к пятну, как в луче, ещё `FLASH.follow` с
      b.follow = Math.max(0, b.follow - dt)
      b.ack = Math.max(0, b.ack - dt)
      if (morning || inBeam || b.follow > 0) {
        b.memory = H.memory
        if (st === "lost") this.setState(b, "lit")
      } else if (st === "lit") {
        b.memory -= dt
        if (b.memory <= 0) this.setState(b, "lost")
      }

      if (b.info.state === "lit") {
        // пятно у входа (ворота или свободный причал снаружи молов) — лодка видит вход и правит прямо в
        // него; утром — к ближнему к себе входу
        const entry = morning ? this.entryNear(b.x, b.z, Infinity) : this.entryNear(s.x, s.z, 1)
        const lure = entry !== null
        const tx = entry ? entry.x : s.x
        // к берегу ближе `SHORE.keepOff` не правит: пятно на суше — лодка ждёт у кромки
        const tz = entry ? entry.z : Math.min(s.z, COAST_Z)
        const d = Math.hypot(tx - b.x, tz - b.z)
        this.turnTo(b, Math.atan2(tx - b.x, tz - b.z), dt)
        const want = lure ? H.speed : H.speed * Math.min(1, d / BOAT.arrive)
        b.speed += (Math.max(want, 0.25) - b.speed) * Math.min(1, dt * H.accel)
        b.lostFor = 0
        b.signal = 0
      } else {
        // потерян: медленный дрейф, курс гуляет, у края — обратно в залив
        b.h = wrap(b.h + Math.sin(this.t * 0.37 + b.wanderPhase) * BOAT.wander * H.wander * dt)
        const m = BOAT.margin
        if (b.x < BAY.left + m || b.x > BAY.right - m || b.z < BAY.far || b.z > COAST_Z - 1) {
          this.turnTo(b, this.edgeHeading(b), dt)
        }
        // скала по курсу — отворачивает и подгребает: один луч на всех не наказывает (#147); пароходик
        // идёт прямо, у скалы (гудел — `warned`) сам сбавляет ход: луч успевает подойти
        const away = b.info.kind === "steamer" ? null : this.rockAvoid(b, cur, H)
        if (away !== null) this.turnTo(b, away, dt)
        const slow = b.warned.size > 0 ? H.warnSlow : 1
        b.speed += ((away !== null ? H.drift * BOAT.avoidBoost : H.drift * slow) - b.speed) * Math.min(1, dt * 0.8)
        this.signalStep(b, dt)
        b.callIn -= dt
        if (b.callIn <= 0) {
          b.callIn = BOAT.callGap + this.r() * BOAT.callJitter
          evt("call", b.info.id)
          bus.emit("call", b.info.id)
        }
      }

      b.x += Math.sin(b.h) * b.speed * dt
      b.z += Math.cos(b.h) * b.speed * dt
      if (b.info.state === "lost") {
        b.x += cur.x * H.current * dt
        b.z += cur.z * H.current * dt
      }
      b.x = Math.max(BAY.left, Math.min(BAY.right, b.x))
      b.z = Math.max(BAY.far, b.z)

      // ворота гавани
      if (inGate(b.x, b.z)) {
        this.dockAt(b, this.gateBerth())
        continue
      }
      // наружный причал у мола — свободный и рядом
      const outer = this.outerAt(b.x, b.z)
      if (outer >= 0) {
        this.dockAt(b, outer)
        continue
      }
      // на сушу не выходит: ближе `SHORE.keepOff` к урезу — только в самой гавани (за воротами — `docked` выше)
      if (b.z > COAST_Z && Math.hypot(b.x - GATE.x, b.z - GATE.z) > GATE_RADIUS) b.z = COAST_Z
      // молы: мимо ворот в гавань не пройти
      if (b.z > GATE.z - 1 && Math.abs(b.x - HARBOR.x) < HARBOR.width / 2 + 2) b.z = GATE.z - 1

      // скалы: тревожный гудок заранее, крушение вплотную
      for (let i = 0; i < rocks.length; i++) {
        const rk = rocks[i]
        const d = Math.hypot(b.x - rk.x, b.z - rk.z)
        // утром скалы видны: корабль обходит их бортом, а не бьётся
        if (morning) {
          const keep = rk.r + H.hitRadius + 0.5
          if (d < keep && d > 1e-6) {
            b.x = rk.x + ((b.x - rk.x) / d) * keep
            b.z = rk.z + ((b.z - rk.z) / d) * keep
          }
          continue
        }
        if (d < rk.r + H.hitRadius) {
          b.speed = 0
          this.wreck(b, i)
          break
        }
        if (d < rk.r + H.warnRadius && !b.warned.has(i)) {
          b.warned.add(i)
          b.info.nearMiss = rk.name
          changed = true
          evt("warn", b.info.id, "rock=" + i)
          bus.emit("warn", b.info.id)
        } else if (b.warned.has(i) && d > rk.r + H.warnRadius + 3) b.warned.delete(i)
      }
    }
    if (changed) this.publish()
  }

  /** Сигнал потерянного: долго без луча — мигает `FLASH.signalFor` с; без ответа гаснет и через
   *  `FLASH.signalAfter` просит снова. */
  private signalStep(b: Boat, dt: number): void {
    if (b.signal > 0) {
      b.signal -= dt
      if (b.signal <= 0) {
        b.signal = 0
        b.lostFor = 0
        evt("signal", b.info.id, "off")
      }
      return
    }
    b.lostFor += dt
    if (b.lostFor < FLASH.signalAfter) return
    b.signal = FLASH.signalFor
    evt("signal", b.info.id, "x=" + b.x.toFixed(1), "z=" + b.z.toFixed(1))
    bus.emit("signal", b.info.id)
  }

  /** Мировая точка → logical px экрана через линзу камеры (как `scene/marks.ts`); `null` до первого кадра. */
  private screenOf(): { w: number; h: number; at: (x: number, y: number, z: number) => [number, number] } | null {
    const cam = this.scene.camera
    const [w, h] = cam.displaySize
    if (!(w > 0 && h > 0)) return null
    const lens = Mat4.perspective((cam.fov * Math.PI) / 180, w / h, cam.near, cam.far).mul(cam.worldMatrix.invert())
    return {
      w,
      h,
      at: (x, y, z) => {
        const p = lens.transformPoint([x, y, z])
        return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h]
      },
    }
  }

  /** Тап — вспышка из фонаря (не чаще `FLASH.cooldown`): отвечает ближайший мигающий корабль у точки на
   *  воде (допуск — от `pickNear` у берега до `pickFar` у горизонта) или у фонаря на экране (`tapZone` pt —
   *  по дальнему, чей фонарь у самого горизонта, тоже попасть), он идёт к пятну `FLASH.follow` с. */
  private onTap(at: { u: number; v: number; x: number; z: number; hit: boolean }): void {
    if (phase.value !== "night" || this.t - this.lastFlash < FLASH.cooldown) return
    this.lastFlash = this.t
    this.flashT = BOAT.flash
    this.flashAt = { x: at.x, z: at.z, hit: at.hit }
    let best: Boat | null = null
    // доля допуска (< 1 — попал): ближе по воде или по экрану к фонарю — тот и отвечает
    let bestD = 1
    const k = Math.max(0, Math.min(1, (BAY.near - at.z) / (BAY.near - BAY.far)))
    const pick = FLASH.pickNear + (FLASH.pickFar - FLASH.pickNear) * k
    const screen = this.screenOf()
    for (const b of this.boats) {
      if (b.info.state !== "lost" || b.signal <= 0) continue
      let d = at.hit ? Math.hypot(b.x - at.x, b.z - at.z) / pick : Infinity
      const seen = boatsNow.find((o) => o.id === b.info.id)
      if (screen && seen) {
        const [sx, sy] = screen.at(b.x, seen.lantern, b.z)
        const tx = ((at.u + 1) / 2) * screen.w
        const ty = ((1 - at.v) / 2) * screen.h
        d = Math.min(d, Math.hypot(sx - tx, sy - ty) / BOAT.tapZone)
      }
      if (d < bestD) {
        best = b
        bestD = d
      }
    }
    if (best) {
      best.signal = 0
      best.lostFor = 0
      best.follow = FLASH.follow
      best.ack = BOAT.ack
      // вспышка — у ответившего
      this.flashAt = { x: best.x, z: best.z, hit: true }
    }
    evt("reply", best ? best.info.id : "miss", "x=" + this.flashAt.x.toFixed(1), "z=" + this.flashAt.z.toFixed(1))
    bus.emit("reply", best ? best.info.id : null)
  }

  /** Вспышка: всплеск света у точки, кольцо на воде, точечный свет и тонкий луч от окна фонарной
   *  (тап в небо — только луч к горизонту). Узлы одни на ночь. */
  private drawFlash(t: number, wind: number): void {
    const fx = this.fx
    const on = this.flashT > 0
    const nodes = this.fxNodes
    for (let i = 0; i < nodes.length; i++) nodes[i].visible = on
    if (!on) return
    const k = 1 - this.flashT / BOAT.flash // 0 → 1
    const a = Math.pow(1 - k, 1.6)
    const { x, z, hit } = this.flashAt
    const far = Math.max(0, Math.min(1, (-z - 30) / 45))
    const y = hit ? waveAt(x, z, t, wind, wp).y : 0
    fx.burst.visible = hit
    fx.ring.visible = hit
    fx.light.visible = hit
    // ореол к камере: быстро раскрывается и тает (огонь, не шар); ниже — над водой, без «шляпки»
    // низ ореола — у воды (вода его не срезает), гаснет медленнее точечного света
    const bs = (2.5 + 3 * Math.min(1, k * 5)) * (1 + far)
    fx.burst.position = v3(x, y + 0.32 * bs, z)
    fx.burst.scale = v3(bs, bs, 1)
    tint(fx.burst.material, "#ffffff", 255 * Math.pow(1 - k, 0.8))
    fx.ring.position = v3(x, y + 0.3, z)
    fx.ring.scale = (4 + 22 * Math.sqrt(k)) * (1 + 0.5 * far)
    tint(fx.ring.material, "#ffffff", 255 * a)
    fx.light.position = v3(x, y + 5, z)
    fx.light.intensity = FLASH_LUMENS * a
    // луч вспышки — от окна фонарной к точке (в небо — к горизонту, выше воды)
    const ty = hit ? y + 1 : 30
    const tz = hit ? z : BAY.far * 2
    const dx = x - LAMP.x
    const dz = tz - LAMP.z
    const k0 = Math.min(0.5, (WINDOW_DEPTH + 2) / Math.max(1, Math.hypot(dx, dz)))
    const sx = LAMP.x + dx * k0
    const sy = LAMP.y + (ty - LAMP.y) * k0
    const sz = LAMP.z + dz * k0
    const len = Math.hypot(x - sx, ty - sy, tz - sz)
    const w = 0.06 + 0.14 * (1 - k)
    fx.ray.position = v3((sx + x) / 2, (sy + ty) / 2, (sz + tz) / 2)
    fx.ray.lookAt(v3(x, ty, tz), "y")
    fx.ray.scale = v3(w, len, w)
    tint(fx.ray.material, "#ffffff", 255 * (0.85 * a))
  }

  /** Удар о скалу `i`: вспышка и кольцо пены между лодкой и скалой, скала проступает и без луча. */
  private wreck(b: Boat, i: number): void {
    const rk = rocks[i]
    const d = Math.max(0.01, Math.hypot(b.x - rk.x, b.z - rk.z))
    const at = { x: rk.x + ((b.x - rk.x) / d) * rk.r, z: rk.z + ((b.z - rk.z) / d) * rk.r }
    // короткая искра удара (не клякса), два кольца пены контуром (быстрое и медленное) и брызги —
    // капли веером вверх (летят по `draw`, без ГПСЧ — ночь та же); узлы из пула, вид — `draw`
    const fx = this.freeSplashes.pop() ?? this.newSplash()
    fx.flash.position = [at.x, 1.0, at.z]
    fx.flash.visible = fx.ring.visible = fx.ring2.visible = true
    b.splash = { ...fx, at }
    revealRock(i, BOAT.rockReveal)
    this.spawnIn = Math.max(this.spawnIn, BOAT.wreckQuiet)
    evt("wreck", b.info.id, "rock=" + i, "x=" + at.x.toFixed(1), "z=" + at.z.toFixed(1))
    // до `setState`: слушатели `ship … wrecked` (сигнальная ракета, `flare.ts`) берут место удара отсюда
    lastWreck.id = b.info.id
    lastWreck.x = at.x
    lastWreck.z = at.z
    this.setState(b, "wrecked")
  }

  /** Курс потерянного от края обратно в залив: к середине, но в сторону от ближайшей скалы — иначе все
   *  развороты сходятся в одну точку, и скала у неё ловит корабль за кораблём (#147). */
  private edgeHeading(b: Boat): number {
    let tx = 0
    let tz = (BAY.near + BAY.far) / 2
    let best = Infinity
    let nx = 0
    let nz = 0
    for (const rk of rocks) {
      const d = Math.hypot(tx - rk.x, tz - rk.z)
      if (d < best) {
        best = d
        nx = rk.x
        nz = rk.z
      }
    }
    // цель — на `edgeAway` м от ближайшей к середине скалы, по ту сторону от корабля
    if (best < BOAT.edgeAway) {
      const ax = tx - nx
      const az = tz - nz
      const side = Math.sign((b.x - nx) * az - (b.z - nz) * ax) || 1
      // обходим скалу с той стороны, где корабль: смещаем цель вбок от линии корабль — скала
      const l = Math.hypot(ax, az) || 1
      tx = nx + (-az / l) * side * BOAT.edgeAway
      tz = nz + (ax / l) * side * BOAT.edgeAway
    }
    return Math.atan2(tx - b.x, tz - b.z)
  }

  /** Потерянный у скалы и идёт на неё (с течением): курс по касательной в сторону от неё; `null` — не надо. */
  private rockAvoid(b: Boat, cur: { x: number; z: number }, H: { warnRadius: number; current: number }): number | null {
    const vx = Math.sin(b.h) * b.speed + cur.x * H.current
    const vz = Math.cos(b.h) * b.speed + cur.z * H.current
    let pick: number | null = null
    let near = Infinity
    for (const rk of rocks) {
      const dx = rk.x - b.x
      const dz = rk.z - b.z
      const d = Math.hypot(dx, dz)
      const reach = rk.r + H.warnRadius + BOAT.avoidExtra
      if (d > reach || d >= near) continue
      // сближается ли со скалой
      if (vx * dx + vz * dz <= 0) continue
      near = d
      // касательная — та, что ближе к нынешнему курсу; у самой скалы — круче от неё
      const toRock = Math.atan2(dx, dz)
      const lean = Math.PI / 2 + (Math.PI / 4) * Math.max(0, 1 - (d - rk.r) / (reach - rk.r))
      const a = wrap(toRock + lean)
      const c = wrap(toRock - lean)
      pick = Math.abs(wrap(a - b.h)) < Math.abs(wrap(c - b.h)) ? a : c
    }
    return pick
  }

  /** Нарисованный корабль догоняет симуляционный (`GLIDE`): критически демпфированная пружина по месту и
   *  курсу — скорость и поворот на картинке меняются без рывка. Шаг не больше `GLIDE.step` (ночь на
   *  ускорении — несколько шагов); далеко (скачок) — сразу на месте. */
  private glide(b: Boat, dt: number): void {
    if (Math.hypot(b.x - b.gx, b.z - b.gz) > GLIDE.snap) {
      b.gx = b.x
      b.gz = b.z
      b.gh = b.h
      b.gvx = b.gvz = b.gw = 0
    }
    const p = GLIDE.pos
    const q = GLIDE.yaw
    let left = Math.min(dt, 1)
    while (left > 1e-6) {
      const s = Math.min(left, GLIDE.step)
      left -= s
      b.gvx += (p * p * (b.x - b.gx) - 2 * p * b.gvx) * s
      b.gvz += (p * p * (b.z - b.gz) - 2 * p * b.gvz) * s
      b.gx += b.gvx * s
      b.gz += b.gvz * s
      b.gw += (q * q * wrap(b.h - b.gh) - 2 * q * b.gw) * s
      b.gh = wrap(b.gh + b.gw * s)
    }
  }

  private turnTo(b: Boat, target: number, dt: number): void {
    const max = rad(HANDLING[b.info.kind].turnRate) * dt
    b.h = wrap(b.h + Math.max(-max, Math.min(max, wrap(target - b.h))))
  }

  /** Место свободно: на нём никто не стоит и никто к нему не идёт. */
  private berthFree(i: number): boolean {
    for (const o of this.boats) if (o.info.state === "docked" && o.berth === i) return false
    return true
  }

  /** Место для вошедшего в ворота: первое свободное в гавани; все заняты — первое свободное на якорной
   *  стоянке (`anchorAt`). Стоящих никто не сменяет. */
  private gateBerth(): number {
    for (let i = 0; i < DOCK_SLOTS.length; i++) if (this.berthFree(i)) return i
    for (let i = ANCHOR_BASE; ; i++) if (this.berthFree(i)) return i
  }

  /** Свободный наружный причал, к точке подхода которого корабль подошёл ближе `entryR` (−1 — нет). */
  private outerAt(x: number, z: number): number {
    for (let i = 0; i < OUTER.length; i++) {
      const o = OUTER[i]
      if (Math.hypot(x - o.ex, z - o.ez) < OUTER_ENTRY.entryR && this.berthFree(DOCK_SLOTS.length + i)) return DOCK_SLOTS.length + i
    }
    return -1
  }

  /** Ближний к точке вход — ворота или свободный наружный причал, — если до него не дальше его зоны
   *  притяжения × `k` (ворота — `BOAT.gateLure`, причал — `OUTER_ENTRY.lure`); иначе `null`. */
  private entryNear(x: number, z: number, k: number): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null
    let bd = Infinity
    const dg = Math.hypot(x - GATE.x, z - GATE.z)
    if (dg < BOAT.gateLure * k) {
      best = GATE
      bd = dg
    }
    for (let i = 0; i < OUTER.length; i++) {
      const o = OUTER[i]
      const d = Math.hypot(x - o.ex, z - o.ez)
      if (d < OUTER_ENTRY.lure * k && d < bd && this.berthFree(DOCK_SLOTS.length + i)) {
        best = { x: o.ex, z: o.ez }
        bd = d
      }
    }
    return best
  }

  /** Встал в гавань — на место `berth` (на якорную стоянку — сперва к её точке подхода). */
  private dockAt(b: Boat, berth: number): void {
    b.berth = berth
    b.via = berth >= ANCHOR_BASE ? 0 : 1
    const c = this.berthCenter(berth, BODY[b.info.kind].length * BODY[b.info.kind].dockSize)
    b.berthFrom = Math.max(0.5, Math.hypot(c.x - b.x, c.z - b.z))
    this.setState(b, "docked")
  }

  /** Центр места (в гавани — по длине у причала: для лодки `3,69 × dockSize`; снаружи и на якоре — по месту). */
  private berthCenter(berth: number, len = BODY.fishing.length * BOAT.dockSize): { x: number; z: number } {
    if (berth >= ANCHOR_BASE) return anchorAt(berth - ANCHOR_BASE)
    if (berth >= DOCK_SLOTS.length) return OUTER[berth - DOCK_SLOTS.length]
    const [dx, row] = DOCK_SLOTS[berth]
    return harborSpot(dx, row, len)
  }

  /** Пул колец ряби — на ночь не пересоздаются, скрытые не рисуются. */
  private buildRipples(): void {
    const tex = foamTexture(0.16)
    for (let i = 0; i < RIPPLE.pool * RIPPLE.rings; i++) {
      const m = Mesh.plane({
        name: "dock-ripple",
        normal: [0, 1, 0],
        scale: RIPPLE.scale,
        material: Material.unlit({ color: "#ffffff00", map: tex, transparent: true, depthWrite: false }),
        castShadows: false,
      })
      m.visible = false
      this.ripples.push(m)
      this.scene.add(m)
    }
  }

  /** Рябь у стоящих у причала и на якоре (и у лодки пролога на её месте); у пустых мест — ничего. */
  private drawRipples(t: number, wind: number): void {
    let n = 0
    for (const b of this.boats) {
      if (b.info.state !== "docked" || b.berth < 0 || !b.rig || b.via === 0) continue
      const c = this.berthCenter(b.berth, BODY[b.info.kind].length * BODY[b.info.kind].dockSize)
      n = this.ripple(n, b.x, b.z, Math.hypot(b.x - c.x, b.z - c.z), b.info.id, t, wind)
    }
    if (heroAt.on) n = this.ripple(n, heroAt.x, heroAt.z, Math.hypot(heroAt.x - HERO_BERTH.x, heroAt.z - HERO_BERTH.z), 0, t, wind)
    for (let i = n; i < this.rippleUsed; i++) this.ripples[i].visible = false
    this.rippleUsed = n
  }

  /** Кольца одного корпуса с `n`-го в пуле: по очереди расходятся и тают; `d` м — до его места (дальше
   *  `RIPPLE.settle` — ещё идёт, колец нет). Фаза — от `id`: кадр в кадр при том же сиде. Возвращает
   *  следующий свободный номер пула. */
  private ripple(n: number, x: number, z: number, d: number, id: number, t: number, wind: number): number {
    const settle = Math.max(0, Math.min(1, 1 - (d - 0.3) / RIPPLE.settle))
    if (settle <= 0 || n + RIPPLE.rings > this.ripples.length) return n
    const y = waveAt(x, z, t, wind, wp).y + RIPPLE.lift
    const ph = id * 0.37
    for (let k = 0; k < RIPPLE.rings; k++) {
      const u = (this.t / RIPPLE.period + ph + k / RIPPLE.rings) % 1
      const m = this.ripples[n++]
      const a = Math.round((RIPPLE.alpha * settle * Math.min(1, u / 0.15) * (1 - u) * (1 - u)) / 4) * 4
      if (a <= 0) {
        if (m.visible) m.visible = false
        continue
      }
      if (!m.visible) m.visible = true
      const g = 1 + RIPPLE.grow * u
      m.position = v3(x, y, z)
      m.scale = v3(RIPPLE.scale[0] * g, 1, RIPPLE.scale[2] * g)
      tint(m.material, "#ffffff", a)
    }
    return n
  }

  /** В гавани: дальше сам — к своему месту, сбавляя ход; у места разворачивается носом к пирсу (к берегу).
   *  На якорную стоянку — сперва к точке подхода в открытой воде (мимо молов), оттуда к месту. */
  private harborStep(b: Boat, dt: number): void {
    const c = this.berthCenter(b.berth, BODY[b.info.kind].length * BODY[b.info.kind].dockSize)
    if (b.via === 0) {
      const a = anchorAt(b.berth - ANCHOR_BASE)
      const de = Math.hypot(a.ex - b.x, a.ez - b.z)
      if (de < 1) {
        b.via = 1
        b.berthFrom = Math.max(0.5, Math.hypot(c.x - b.x, c.z - b.z))
      } else {
        this.turnTo(b, Math.atan2(a.ex - b.x, a.ez - b.z), dt)
        const v = BOAT.harborSpeed
        b.x += Math.sin(b.h) * v * dt
        b.z += Math.cos(b.h) * v * dt
        return
      }
    }
    const tx = c.x
    const tz = c.z
    const d = Math.hypot(tx - b.x, tz - b.z)
    // у места — носом к пирсу (курс 0), издали — к месту
    const near = Math.max(0, Math.min(1, 1 - (d - 0.5) / 2))
    this.turnTo(b, wrap(Math.atan2(tx - b.x, tz - b.z) * (1 - near)), dt)
    if (d < 0.15) return
    const v = Math.min(d / Math.max(dt, 1e-3), BOAT.harborSpeed * Math.min(1, d / 3 + 0.15))
    // последние метры — прямо к точке: курс уже выровнен, не кружит
    const ax = near > 0.5 ? (tx - b.x) / d : Math.sin(b.h)
    const az = near > 0.5 ? (tz - b.z) / d : Math.cos(b.h)
    b.x += ax * v * dt
    b.z += az * v * dt
  }

  /** Разбит: крен и погружение; команда уходит на шлюпке — к воротам, за ними к причалу. */
  private wreckStep(b: Boat, dt: number): void {
    b.sunk += dt
    if (b.splash && b.sunk > BOAT.splash) this.removeSplash(b)
    if (!b.lifeboatSent && b.sunk > 0.6) {
      const lb = this.freeLives.pop() ?? this.newLife()
      lb.node.visible = true
      // шлюпка — у борта, с той стороны, где нет скалы: видна рядом с обломками, а не в камне
      const off = 4.2
      const rk = rocks.reduce<{ x: number; z: number } | null>(
        (best, r) => (!best || Math.hypot(r.x - b.x, r.z - b.z) < Math.hypot(best.x - b.x, best.z - b.z) ? r : best),
        null,
      )
      const sx = Math.cos(b.h)
      const sz = -Math.sin(b.h)
      const side = rk && (rk.x - b.x) * sx + (rk.z - b.z) * sz > 0 ? -1 : 1
      b.lifeboatAt = { x: b.x + sx * off * side, z: b.z + sz * off * side }
      b.lifeboatSent = true
      b.lifeboat = lb
      evt("lifeboat", b.info.id)
    }
    if (b.lifeboat && b.lifeboatLeg < 2) {
      const p = b.lifeboatAt
      // сначала к воротам (чуть перед ними), потом внутрь, к причалу
      const tx = GATE.x
      // за воротами шлюпка уходит к берегу вдоль мола — у причала места лодкам
      const tz = b.lifeboatLeg === 0 ? GATE.z - 1 : GATE.z + 1
      const d = Math.hypot(tx - p.x, tz - p.z)
      if (d > 0.6) {
        const v = Math.min(d, BOAT.lifeboatSpeed * dt)
        p.x += ((tx - p.x) / d) * v
        p.z += ((tz - p.z) / d) * v
      } else if (b.lifeboatLeg === 0) b.lifeboatLeg = 1
      else {
        b.lifeboatLeg = 2
        this.dropLife(b)
        evt("lifeboat", b.info.id, "harbor")
      }
    }
  }

  /** Узлы — по состоянию: качание в такт воде, фонарь (мигает у потерянного), след в луче, флажок в
   *  гавани, крен разбитого, шлюпка с вёслами. Без узлов ничего не пишем: утонувший и ушедший с причала
   *  отдают их в пул; видимость, материал и масштаб — только при перемене (`Rig.seen`). */
  private draw(): void {
    const t = nightTime.value
    const wind = weather.value.wind
    boatsNow.length = 0
    this.drawFlash(t, wind)
    this.bows.begin()
    for (let bi = 0; bi < this.boats.length; bi++) {
      const b = this.boats[bi]
      // кильватер — по пути корабля в мире: в луче на ходу ярко, потерянный — тускло, в гавани тает
      const st0 = b.info.state
      const mode = st0 === "lit" && b.speed > 0.8 ? "bright" : st0 === "lost" || st0 === "lit" ? "dim" : "none"
      const B = BODY[b.info.kind]
      const size = B.size * b.vary
      const stern = B.stern * size
      // только что появился — нарисован позади по курсу (идёт из-за горизонта, `ARRIVE`)
      const arrive = Math.min(1, b.age / ARRIVE.time)
      // отставание — вдоль курса появления (`h0`), не нынешнего: при повороте к лучу картинка описывала
      // дугу радиусом в `back` м и металась с ускорением (#167)
      const back = ARRIVE.back * (1 - arrive) ** ARRIVE.ease
      this.glide(b, clock.dt)
      const px = b.gx - Math.sin(b.h0) * back
      const pz = b.gz - Math.cos(b.h0) * back
      this.wakes.trail(b.info.id, px, pz, b.gh, mode, stern, B.wake, t, st0 === "docked")
      // бурун у форштевня — у идущих (в луче — светлый, потерянный — бледный), на гребне — шлепок брызг;
      // пока корпус под горизонтом — нет
      if (b.rig && mode !== "none" && arrive > 0.6)
        this.bows.bow(b.info.id, px, pz, b.gh, B.bow * size, size * B.bowK, Math.min(1, b.speed / SHIP.speed), st0 === "lit", t, wind, clock.dt, this.surf)
      const st = b.info.state
      // утонул целиком — узлы в пул
      if (b.rig && st === "wrecked" && b.sunk >= BOAT.sink) this.dropRig(b)
      if (b.rig) this.drawBoat(b, b.rig, t, wind, px, pz, arrive)
      if (b.splash) {
        const fx = b.splash
        const k = Math.min(1, b.sunk / BOAT.splash)
        // искра — доли секунды (k·10 ≈ 0,36 с), не шар на полэкрана
        fx.flash.scale = 0.8 + 1.4 * Math.min(1, k * 10)
        tint(fx.flash.material, LOOK.splash, 150 * Math.max(0, 1 - k * 6))
        // кольца — над пятном луча и гребнем волны; внешнее уходит за край пятна, на тёмную воду
        const sy = waveAt(fx.at.x, fx.at.z, t, wind, wp).y + 0.3
        fx.ring.position = v3(fx.at.x, sy, fx.at.z)
        fx.ring2.position = v3(fx.at.x, sy + 0.02, fx.at.z)
        fx.ring.scale = 3 + 19 * Math.sqrt(k)
        tint(fx.ring.material, "#ffffff", 190 * (1 - k))
        fx.ring2.scale = 2 + 7 * k
        tint(fx.ring2.material, "#ffffff", 170 * (1 - k * k))
        // капли: веер по кругу, каждая своя высота; падают и прячутся под воду
        const s = b.sunk
        const drops = fx.drops
        for (let i = 0; i < drops.length; i++) {
          const d = drops[i]
          const a = (i / drops.length) * Math.PI * 2 + 0.4
          const up = BOAT.dropUp * (0.7 + 0.3 * ((i * 7) % 5) / 4)
          const out = BOAT.dropOut * (0.6 + 0.4 * ((i * 3) % 4) / 3)
          const dy = 1 + up * s - 4.9 * s * s
          d.visible = s < BOAT.dropLife && dy > sy - 0.3
          if (!d.visible) continue
          d.position = v3(fx.at.x + Math.cos(a) * out * s, dy, fx.at.z + Math.sin(a) * out * s)
          d.scale = 1 - 0.5 * (s / BOAT.dropLife)
        }
      }
      if (b.lifeboat) {
        const lb = b.lifeboat
        const p = b.lifeboatAt
        waveAt(p.x, p.z, t, wind, wp)
        const ly = wp.y
        const lpitch = wp.pitch
        const lroll = wp.roll
        const tz = b.lifeboatLeg === 0 ? GATE.z - 1 : GATE.z + 3
        lb.node.position = v3(p.x, ly, p.z)
        lb.node.scale = BOAT.lifeboatSize
        lb.node.eulerAngles = v3(deg(lpitch), deg(Math.atan2(GATE.x - p.x, tz - p.z)), deg(lroll))
        // вёсла: гребок ~0,8 Гц, вперёд-назад и чуть из воды
        const stroke = Math.sin(this.t * 5)
        const oars = lb.oars
        for (let i = 0; i < oars.length; i++)
          oars[i].eulerAngles = v3(0, 28 * stroke * (i % 2 ? -1 : 1), -10 + 10 * Math.cos(this.t * 5))
      }
    }
    this.bows.end()
    this.wakes.draw(t, wind)
    this.drawRipples(t, wind)
  }

  /** Лодка с узлами: позиция и поворот — каждый кадр (качается в такт воде, у причала тоже — иначе в
   *  шторм волна режет корпус); крен и осадка разбитого, уход с причала; остальное — при перемене. */
  private drawBoat(b: Boat, r: Rig, t: number, wind: number, px: number, pz: number, arrive: number): void {
    const st = b.info.state
    const seen = r.seen
    waveAt(px, pz, t, wind, wp)
    // приходит из-за горизонта — уже на воде (не всплывает снизу, #167)
    let y = wp.y
    let roll = deg(wp.roll)
    let pitch = deg(wp.pitch)
    if (st === "wrecked") {
      const k = Math.min(1, b.sunk / BOAT.sink)
      roll += 52 * Math.min(1, b.sunk / 1.2)
      pitch += 18 * k
      y -= 3.4 * k * k
    }
    // корпус — одного размера на всём заливе (перспектива сама делает дальний мельче); у ворот — уже к
    // размеру у причала (внутрь входит маленькой — не налезает на стоящих у молов)
    const B = BODY[b.info.kind]
    const open = B.size * b.vary
    // огни дальнего крупнее — его видно у горизонта светом, а не размером корпуса
    const lf = 1 + BOAT.farLight * farK(b.z)
    // сжимается за первые `GATE_RADIUS` м от входа к месту (через ворота — к их середине)
    let inK = 0
    if (st === "docked" && b.berth >= 0) {
      const c = this.berthCenter(b.berth, B.length * B.dockSize)
      const gone = b.berthFrom - Math.hypot(c.x - b.x, c.z - b.z)
      inK = Math.max(0, Math.min(1, gone / Math.min(b.berthFrom, GATE_RADIUS)))
      // на швартовах: качка нарастает по мере подхода к месту; фаза — от id, кадр в кадр при том же сиде
      const ph = b.info.id * 2.39
      const w = this.t * BOAT.mooredRate
      roll += inK * BOAT.mooredRoll * Math.sin(w + ph)
      pitch += inK * BOAT.mooredPitch * Math.sin(w * 0.73 + ph * 1.7)
      y += inK * BOAT.mooredBob * Math.sin(w * 1.21 + ph * 0.6)
    }
    r.node.position = v3(px, y, pz)
    r.node.eulerAngles = v3(pitch, deg(b.gh), roll)
    // только что из-за горизонта — проступает из дымки (`ARRIVE.show`)
    const sk = Math.min(1, arrive / ARRIVE.show)
    const grow = 0.05 + 0.95 * sk * sk * (3 - 2 * sk)
    const sc = (open + (B.dockSize - open) * inK) * grow
    if (sc !== seen.scale) r.node.scale = seen.scale = sc
    const e = (boatsPool[boatsNow.length] ??= { id: 0, x: 0, y: 0, z: 0, scale: 0, mast: 0, state: st, signal: false, lantern: 0 })
    e.id = b.info.id
    e.x = px
    e.y = y
    e.z = pz
    e.scale = sc
    e.mast = B.mast
    e.state = st
    e.signal = st === "lost" && b.signal > 0
    e.lantern = y + B.lantern[1] * sc
    boatsNow.push(e)
    // фонарь: потерянный мигает (гаснет целиком), в луче и в гавани — ровный и светлее, разбитый гаснет
    const steady = st === "lit" || st === "docked"
    const sig = st === "lost" && b.signal > 0
    // утром (`daylight`) фонари погашены — в гавани и в заливе
    const on = daylight.value
      ? false
      : st === "wrecked"
        ? b.sunk < 0.5
        : sig
          ? (this.t * BOAT.signalHz) % 1 < BOAT.signalOn
          : st === "lost"
            ? (this.t * BOAT.blinkHz + b.info.id * 0.37) % 1 < BOAT.blinkOn
            : true
    if (+on !== seen.on) r.lantern.visible = Boolean((seen.on = +on))
    // в гавани — без ореола: у причала огни стоят тесно и сливались бы в пятно
    const glowOn = on && st !== "docked"
    if (+glowOn !== seen.glow) r.glow.visible = Boolean((seen.glow = +glowOn))
    // ответил («понял», `ack`) — огонь и ореол тёплые, как у сигнала: бледный ореол `lit` раздутым читался серой шапкой
    const ack = st === "lit" && b.ack > 0
    const look = st === "docked" ? "docked" : ack ? "ack" : steady ? "lit" : sig ? "signal" : "lost"
    if (look !== seen.look) {
      seen.look = look
      const warm = sig || ack
      r.lantern.material = warm ? this.mats.lanternSignal : steady ? this.mats.lanternLit : this.mats.lanternLost
      r.glow.material = warm ? this.mats.glowSignal : steady ? this.mats.glowLit : this.mats.glowLost
      r.flag.visible = look === "docked"
      // у причала огонь на мачте тёплый — гавань светится домашним светом
      if (look === "docked") r.lantern.material = this.mats.lanternDock
    }
    // сигнал (#108) — фонарь на мачте мигает тёплым, ореол-сфера раздувается на каждой вспышке, над мачтой —
    // луч-«вспых»; вокруг фонаря расходится и гаснет кольцо. Ответил — кольцо схлопывается в фонарь, огонь
    // вспыхивает и ровно горит («понял»)
    const ackK = b.ack / BOAT.ack
    const ph = sig ? ((this.t * BOAT.signalHz) % 1) / BOAT.signalOn : 1
    const puff = sig && ph < 1 ? Math.sin(Math.PI * Math.sqrt(ph)) : 0
    // у сигнала ореол-сфера чуть шире огня: крупная читалась плоским диском-«печеньем»
    // только что из-за горизонта — огонь разгорается из точки
    const kindle = Math.max(0.05, Math.min(1, arrive / ARRIVE.light))
    // туман (#156): ореол корабля вне луча шире; ступенями 1/20 — масштаб меняется только при заметной перемене
    const fv = Math.round(fogVeil(weather.value.fog) * 20) / 20
    const fogK = st === "lost" || st === "waited" ? 1 + BOAT.fogGlow * fv : 1
    const gs = (sig ? 0.9 + 0.5 * puff : 1 + 1.2 * ackK) * lf * kindle * fogK
    const ls = (sig ? 1.25 + 0.3 * puff : 1 + 1.2 * ackK) * lf * kindle
    if (gs !== seen.gs) r.glow.scale = seen.gs = gs
    if (ls !== seen.ls) r.lantern.scale = seen.ls = ls
    const flareOn = sig && on
    if (+flareOn !== seen.flare) r.flare.visible = Boolean((seen.flare = +flareOn))
    if (flareOn) r.flare.scale = v3(1, 0.75 + 0.5 * puff, 1)
    // кольцо: пока просит — пульс раз в `ringEvery` вспышек; ответили — схлопывается за `ringCollapse` с
    const collapse = !sig && b.ack > 0 && st !== "wrecked" ? (BOAT.ack - b.ack) / BOAT.ringCollapse : 1
    const ringOn = sig || collapse < 1
    if (+ringOn !== seen.ring) r.halo.visible = Boolean((seen.ring = +ringOn))
    if (ringOn) {
      let size: number
      let alpha: number
      if (sig) {
        const rk = ((this.t * BOAT.signalHz) / BOAT.ringEvery) % 1
        size = BOAT.ringFrom + (1 - BOAT.ringFrom) * (1 - (1 - rk) ** 2)
        alpha = 0.95 * (1 - rk) ** 1.3
      } else {
        size = 0.85 * (1 - collapse) ** 1.5
        alpha = 1 - collapse ** 3
      }
      const hs = BOAT.signalRing * size * lf
      r.halo.scale = v3(hs, hs, 1)
      // плоскостью к камере (она неподвижна, смотрит к −z): снимаем курс лодки
      r.halo.eulerAngles = v3(0, -deg(b.gh), 0)
      tint(r.halo.material, LOOK.ring, 255 * alpha)
    }
    // дым пароходика: цепочка шаров от трубы вверх и за корму; в луче чаще, у причала реже, разбитый — нет
    const smoke = r.smoke
    if (smoke.length) {
      const puffing = st !== "wrecked" || b.sunk < 1.5
      const rate = st === "lit" ? SMOKE.rateLit : st === "docked" ? SMOKE.rateDock : SMOKE.rate
      const [fx, fy, fz] = STM.funnel
      b.puff = (b.puff + clock.dt * rate) % 1
      for (let i = 0; i < smoke.length; i++) {
        const p = smoke[i]
        if (p.visible !== puffing) p.visible = puffing
        if (!puffing) continue
        // фаза шара — накоплена по часам ночи (смена темпа без скачка): ночь та же кадр в кадр
        const k = (b.puff + i / smoke.length) % 1
        p.position = v3(fx, fy + SMOKE.rise * Math.sqrt(k), fz - SMOKE.back * k)
        p.scale = (SMOKE.r0 + (SMOKE.r1 - SMOKE.r0) * k) * Math.min(1, (1 - k) * 3) * (st === "docked" ? 0.6 : 1)
      }
    }
    // ходовые огни — у кораблей в пути (в гавани светит причал, у разбитого гаснут с фонарём)
    const runOn = B.run && (st === "lost" || st === "lit" || st === "waited" || (st === "wrecked" && b.sunk < 0.5))
    if (+runOn !== seen.run) r.port.visible = r.star.visible = Boolean((seen.run = +runOn))
    if (runOn) {
      // плоскостью к камере (как кольцо сигнала); дальний крупнее — как фонарь
      r.port.eulerAngles = v3(0, -deg(b.gh), 0)
      r.star.eulerAngles = v3(0, -deg(b.gh), 0)
      if (lf !== seen.rs) r.port.scale = r.star.scale = RUN.size * B.light * (seen.rs = lf)
    }
  }
}
