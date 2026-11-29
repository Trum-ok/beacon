// Мостик (#103) — только для ролика: камера в рубке лодки пролога за мокрым стеклом. Включает точка входа
// `video/bridge.ts` (`VIDEO.bridge = true` в `core/video.ts` до `boot()`), публикуемая игра (`main.ts`) его не видит.
// Пролог (`intro.ts`) тот же: лодка в тумане идёт на скалу, маяк загорается, луч показывает скалу, лодка
// отворачивает. В режиме мостика камера до взлёта чайки — в рубке, взгляд вперёд через окно; потом
// вылетает из окна за чайкой к фонарю, как в обычном прологе.
// Интерьер — в единицах модели лодки (`hero.ts`, нос — +z, до масштаба `BOAT_LOOK.size`): наружные стенки и
// окна рубки прячем (из рубки они закрывают вид), вместо них — рама окна, пульт, штурвал в свете лампы рубки,
// компас и стекло с каплями. Штурвал крутится с поворотом лодки, лампа качается, капли вспыхивают, когда луч
// рядом. Там же `Mist` — скалы залива в клочьях тумана, луч их раздвигает.
import { torus } from "./hero"
import { hex } from "./world"

/** Рубка изнутри, единицы модели лодки. Глаз и взгляд — точки в осях лодки; окно — проём в передней стенке
 *  (`z`, низ и верх, края); переплёт (`mullions` — x стоек) асимметричный: глаз смотрит в середину
 *  среднего стекла. Пульт под окном; штурвал перед ним (центр, радиус, оборотов на радиан поворота лодки
 *  в секунду — `spin`); компас на пульте. */
export const ROOM = {
  eye: [0, 1.03, -0.12] as [number, number, number],
  gaze: [0, 0.9, 6] as [number, number, number],
  /** Выход из рубки (`HELM.exit` в `intro.ts`): камера идёт вперёд сквозь стекло и поднимается над носом —
   *  наружу прямо, а не боком в стенку. */
  out: [0, 1.5, 1.3] as [number, number, number],
  fov: 52,
  win: { z: 0.42, y0: 0.8, y1: 1.14, x0: -0.56, x1: 0.56, mullions: [-0.42, 0.42] },
  console: { z0: 0.22, top: 0.8 },
  /** Штурвал справа внизу кадра (−x — справа: взгляд по +z), перед пультом и нижним краем окна: видны обод,
   *  спицы и рукояти. */
  wheel: { at: [-0.16, 0.95, 0.2] as [number, number, number], r: 0.068, spin: 9 },
  compass: { at: [0.36, 0.81, 0.34] as [number, number, number] },
  wood: "#2a1d14",
  brass: "#8a6a34",
  /** Дерево штурвала — светлее рамы, тёплое свечение: в тёмной рубке читается силуэтом в свете лампы. */
  helmWood: "#7a5232",
  helmGlow: [0.16, 0.075, 0.025] as [number, number, number],
  /** Лампа рубки над штурвалом, за краем кадра справа сверху: тёплый точечный свет, висит и чуть качается
   *  (`swing` — размах в единицах модели, `period` с). */
  lamp: { at: [-0.34, 1.12, 0.02] as [number, number, number], color: "#ffb060", lm: 260, range: 1.6, swing: 0.025, period: 3.4 },
}

/** Части лодки, которые прячем на мостике: стенки, крыша, окна рубки — изнутри они закрывают вид; мачта с
 *  вантами стоит прямо перед окном и вблизи закрывает скалу по курсу. */
const HIDE = /^hero-boat-(cabin|roof|window|door|porthole-frame|porthole$|sidelight|ladder|lifering|searchlight|mast$|yard|stay|truck|masthead|pennant|lantern-cage)|^intro-boat-lantern$/

/** Капли на стекле: белые точки с ярким краем, пара потёков вниз, лёгкая плёнка. Сид — один и тот же кадр. */
const dropsTexture = (): Texture => {
  const W = 768
  const H = 256
  const px = new Uint8Array(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    px[i * 4] = 255
    px[i * 4 + 1] = 255
    px[i * 4 + 2] = 255
    px[i * 4 + 3] = 14
  }
  let s = 20261129
  const rnd = (): number => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
  const dot = (cx: number, cy: number, r: number, a: number): void => {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++)
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue
        const d = Math.hypot(x - cx, y - cy) / r
        if (d > 1) continue
        // ободок ярче середины, блик сверху слева
        const rim = Math.pow(d, 3)
        const hi = Math.max(0, 1 - Math.hypot(x - (cx - r * 0.35), y - (cy - r * 0.35)) / (r * 0.4))
        const k = (y * W + x) * 4
        px[k + 3] = Math.max(px[k + 3], Math.round(255 * a * Math.min(1, 0.25 + 0.6 * rim + hi)))
      }
  }
  // мелкая морось и редкие капли покрупнее
  for (let i = 0; i < 900; i++) dot(rnd() * W, rnd() * H, 0.7 + Math.pow(rnd(), 4) * 2.6, 0.3 + 0.35 * rnd())
  // потёки: капля сползла и оставила дорожку
  for (let i = 0; i < 14; i++) {
    const x = rnd() * W
    const y0 = rnd() * H * 0.6
    const len = 20 + rnd() * 60
    for (let t = 0; t < len; t++) dot(x + Math.sin(t * 0.2) * 0.8, y0 + t, 0.8, 0.25)
    dot(x, y0 + len, 2.2, 0.6)
  }
  return Texture.fromPixels(W, H, px)
}

export interface Bridge {
  node: Node
  /** Точка глаза, взгляда и выхода — дочерние узлы, их мировые позиции и есть камера. */
  eye: Node
  gaze: Node
  out: Node
  /** Поворот штурвала, рад. */
  turn(a: number): void
  /** Лампа рубки на `ms` пролога: висит и качается с лодкой, чуть дрожит; `ms` < 0 — погасить. */
  sway(ms: number): void
  /** Свет луча на стекле 0…1: капли вспыхивают тёплым. */
  glow(a: number): void
}

/** Собирает рубку изнутри в `boat` (узел лодки пролога) и прячет её наружные стенки. */
export const bridge = (boat: Node): Bridge => {
  boat.traverse((n) => {
    if (HIDE.test(n.name)) n.visible = false
  })
  const R = ROOM
  const W = R.win
  const node = new Node()
  node.name = "bridge"
  const wood = Material.lit({ color: R.wood, roughness: 0.8, doubleSided: true })
  const brass = Material.lit({ color: R.brass, roughness: 0.35, metallic: 0.8 })
  const box = (name: string, mat: Material, c: [number, number, number], s: [number, number, number]): Mesh =>
    Mesh.box({ name, material: mat, position: c, scale: s, castShadows: false, receiveShadows: false })

  // рама окна: подоконник, верхний брус, стойки по краям и переплёт
  const midY = (W.y0 + W.y1) / 2
  const cx = (W.x0 + W.x1) / 2
  node.add(
    box("bridge-sill", wood, [cx, W.y0 - 0.02, W.z - 0.02], [W.x1 - W.x0 + 0.2, 0.05, 0.12]),
    box("bridge-header", wood, [cx, W.y1 + 0.06, W.z], [W.x1 - W.x0 + 0.2, 0.12, 0.05]),
    box("bridge-ceiling", wood, [cx, W.y1 + 0.13, (W.z + R.eye[2]) / 2 - 0.1], [W.x1 - W.x0 + 0.3, 0.02, W.z - R.eye[2] + 0.5]),
    box("bridge-post", wood, [W.x0 - 0.04, midY, W.z], [0.09, W.y1 - W.y0 + 0.3, 0.06]),
    box("bridge-post", wood, [W.x1 + 0.04, midY, W.z], [0.09, W.y1 - W.y0 + 0.3, 0.06]),
    box("bridge-wall", wood, [W.x0 - 0.1, midY, (W.z + R.eye[2]) / 2], [0.02, W.y1 - W.y0 + 0.4, W.z - R.eye[2] + 0.4]),
    box("bridge-wall", wood, [W.x1 + 0.1, midY, (W.z + R.eye[2]) / 2], [0.02, W.y1 - W.y0 + 0.4, W.z - R.eye[2] + 0.4]),
    ...W.mullions.map((x) => box("bridge-mullion", wood, [x, midY, W.z], [0.035, W.y1 - W.y0, 0.04])),
  )
  // пульт под окном
  node.add(box("bridge-console", wood, [cx, (0.44 + R.console.top) / 2, (R.console.z0 + W.z) / 2], [W.x1 - W.x0 + 0.2, R.console.top - 0.44, W.z - R.console.z0]))
  // компас в нактоузе: латунный стакан с тусклой картушкой
  const C = R.compass.at
  node.add(Mesh.cylinder({ name: "bridge-compass", radius: 0.032, edges: 16, position: [C[0], C[1], C[2]], scale: [1, 0.035, 1], material: brass, castShadows: false }))
  node.add(Mesh.cylinder({ name: "bridge-compass-card", radius: 0.025, edges: 16, position: [C[0], C[1] + 0.019, C[2]], scale: [1, 0.003, 1], material: Material.lit({ color: "#1a1408", emissive: [0.55, 0.36, 0.14] }), castShadows: false }))

  // штурвал: обод, ступица, восемь спиц с рукоятями; крутится вокруг оси на нас. Стоит на тумбе у пульта,
  // вал уходит в пульт; дерево тёплое и светлее рамы — его освещает лампа рубки
  const helm = Material.lit({ color: R.helmWood, roughness: 0.55, emissive: R.helmGlow })
  const wheel = new Node()
  wheel.name = "bridge-wheel"
  wheel.position = R.wheel.at
  const r = R.wheel.r
  const u = r / 10 // толщины — в долях радиуса
  const [wx, wy, wz] = R.wheel.at
  node.add(
    box("bridge-wheel-stand", wood, [wx, (R.console.top + wy) / 2 - 0.02, R.console.z0 + 0.03], [0.05, wy - R.console.top + 0.04, 0.05]),
    Mesh.cylinder({ name: "bridge-wheel-shaft", radius: 0.9 * u, edges: 10, position: [wx, wy, (wz + R.console.z0) / 2 + 0.02], scale: [1, R.console.z0 - wz + 0.06, 1], eulerAngles: [90, 0, 0], material: brass, castShadows: false }),
  )
  wheel.add(Mesh.from(torus(r, 1.1 * u, 32, 8), { name: "bridge-wheel-rim", material: helm, castShadows: false, receiveShadows: false }))
  wheel.add(Mesh.from(torus(r * 0.55, 0.5 * u, 24, 6), { name: "bridge-wheel-ring", material: brass, castShadows: false, receiveShadows: false }))
  wheel.add(Mesh.cylinder({ name: "bridge-wheel-hub", radius: 2.2 * u, edges: 14, scale: [1, 2.6 * u, 1], eulerAngles: [90, 0, 0], material: brass, castShadows: false }))
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 360
    const spoke = new Node()
    spoke.eulerAngles = [0, 0, a]
    spoke.add(box("bridge-wheel-spoke", helm, [0, (r + 2 * u) / 2, 0], [1.1 * u, r + 2 * u, 1.1 * u]))
    spoke.add(Mesh.cylinder({ name: "bridge-wheel-handle", radius: 0.9 * u, edges: 8, position: [0, r + 4 * u, 0], scale: [1, 4 * u, 1], material: helm, castShadows: false }))
    spoke.add(Mesh.cylinder({ name: "bridge-wheel-cap", radius: 1 * u, edges: 8, position: [0, r + 6.2 * u, 0], scale: [1, 0.6 * u, 1], material: brass, castShadows: false }))
    wheel.add(spoke)
  }
  node.add(wheel)

  // свет рубки: лампа над штурвалом (за кадром справа сверху)
  const L = R.lamp
  const lamp = Light.point({ color: L.color, intensity: L.lm, range: L.range })
  lamp.name = "bridge-lamp"
  lamp.position = L.at
  node.add(lamp)

  // стекло: капли и плёнка; перекрашиваем, когда меняется свет
  const glass = Mesh.plane({
    name: "bridge-glass",
    normal: [0, 0, -1],
    position: [cx, midY, W.z + 0.01],
    scale: [W.x1 - W.x0, W.y1 - W.y0, 1],
    material: Material.unlit({ color: "#c8d8f078", map: dropsTexture(), transparent: true, depthWrite: false, doubleSided: true }),
    castShadows: false,
    receiveShadows: false,
  })
  node.add(glass)

  const eye = new Node()
  eye.position = R.eye
  const gaze = new Node()
  gaze.position = R.gaze
  const out = new Node()
  out.position = R.out
  node.add(eye, gaze, out)
  boat.add(node)

  let glowQ = -1
  return {
    node,
    eye,
    gaze,
    out,
    turn: (a) => {
      wheel.eulerAngles = [0, 0, (a * 180) / Math.PI]
    },
    sway: (ms) => {
      if (ms < 0) {
        lamp.intensity = 0
        return
      }
      const t = (ms / 1000 / L.period) * Math.PI * 2
      lamp.position = [L.at[0] + L.swing * Math.sin(t), L.at[1], L.at[2] + L.swing * 0.6 * Math.sin(t * 0.5 + 1)]
      lamp.intensity = L.lm * (0.92 + 0.08 * Math.sin(ms / 170) * Math.sin(ms / 430))
    },
    glow: (a) => {
      const q = Math.round(Math.max(0, Math.min(1, a)) * 20)
      if (q === glowQ) return
      glowQ = q
      const k = q / 20
      const c = [200 + 55 * k, 216 + 20 * k, 240 - 60 * k].map((v) => Math.round(Math.min(255, v)))
      glass.material.color = hex(c) + Math.round(120 + 135 * k).toString(16).padStart(2, "0")
    },
  }
}

type V3 = [number, number, number]

/** Скалы в дымке (ролик, #103): тёмные силуэты в клочьях тумана низко над водой — «ничего не видно, а маяк
 *  показывает путь». Дымка — у скалы по курсу, у скал залива (`rocks` из `bay.ts`; в прологе их пятно не
 *  высвечивает — `intro.ts` показывает их `revealRock`, пока дымка у них раздвинута) и у лишних скал пролога
 *  `rocks` (x, z, радиус, м) — на пути луча-поиска (`SWEEP` в `intro.ts`) справа от курса, видна из рубки и
 *  показывает, как луч раздвигает дымку, пока лодка ещё далеко. Клочья (в долях радиуса скалы): к камере от
 *  скалы (минус — за ней), вбок, высота середины, ширина, высота, альфа. Пятно ближе `reveal` м — передние
 *  клочья редеют (× `thin`), задние светятся тёплым (× `back`), камень светлеет (`dark` → `lit`); ушёл луч —
 *  дымка снова смыкается за `close` мс. Камера ближе `near` м — дымка гаснет. */
export const MIST = {
  rocks: [[-12, -70, 1.8]] as V3[],
  wisps: [
    [1.5, -0.9, 0.4, 5, 1.3, 0.95], [1.8, 1.2, 0.5, 5.4, 1.4, 0.9], [1.1, 0.2, 0.85, 4, 1.6, 0.8],
    [0.7, -0.4, 1.35, 3, 1.1, 0.55], [-1, 0.5, 0.8, 6, 1.9, 0.75], [-0.6, -1.6, 0.5, 4.6, 1.3, 0.65],
  ] as [number, number, number, number, number, number][],
  night: [150, 170, 214], warm: [255, 224, 168], thin: 0.15, back: 1.35,
  reveal: 7, close: 2600, drift: 0.25, period: 7, near: [4, 10] as [number, number],
  dark: [18, 22, 32], lit: [58, 66, 84],
}

interface MistItem {
  at: V3
  r: number
  wisps: Mesh[]
  q: number[]
  stone: Material | null
  sq: number
  lit: number
  onLit?: () => void
}

/** Дымка у скал пролога в ролике: клочья — плоскости лицом к камере, одна текстура тумана. */
export class Mist {
  readonly node = new Node()
  private items: MistItem[] = []
  private last = -1

  constructor(private map: Texture) {
    this.node.name = "bridge-mist"
  }

  /** Дымка вокруг скалы в `at` радиуса `r`; `stone` — материал её камня (светлеет в луче), `null` — камень
   *  красит сам владелец; `onLit` — каждый кадр, пока луч раздвинул дымку. */
  add(at: V3, r: number, stone: Material | null, onLit?: () => void): void {
    const wisps = MIST.wisps.map(() =>
      Mesh.plane({
        name: "bridge-mist-wisp",
        normal: [0, 0, 1],
        material: Material.unlit({ color: "#ffffff00", map: this.map, transparent: true, depthWrite: false, doubleSided: true }),
        castShadows: false,
        receiveShadows: false,
      }),
    )
    this.node.add(...wisps)
    this.items.push({ at, r, wisps, q: wisps.map(() => -1), stone, sq: -1, lit: 0, onLit })
  }

  /** Кадр на `ms` пролога: пятно луча (`sx`, `sz`) с силой `power`, глаз камеры `eye`; `show` — снаружи. */
  pose(ms: number, sx: number, sz: number, power: number, eye: { x: number; y: number; z: number }, show: boolean): void {
    const dt = this.last < 0 ? 0 : Math.max(0, ms - this.last)
    this.last = ms
    this.node.visible = show
    if (!show) return
    const M = MIST
    const t = ms / 1000
    this.items.forEach((it, j) => {
      const d = Math.hypot(sx - it.at[0], sz - it.at[2])
      const k = d < M.reveal * 0.6 ? 1 : d > M.reveal ? 0 : 1 - (d - M.reveal * 0.6) / (M.reveal * 0.4)
      it.lit = Math.max(power * k * k * (3 - 2 * k), it.lit - dt / M.close)
      const lit = it.lit
      if (lit > 0.3) it.onLit?.()
      if (it.stone) {
        const sq = Math.round(lit * 24)
        if (sq !== it.sq) {
          it.sq = sq
          it.stone.color = hex(M.dark.map((c, i) => c + (M.lit[i] - c) * (sq / 24)))
        }
      }
      const cx = eye.x - it.at[0]
      const cz = eye.z - it.at[2]
      const cd = Math.hypot(cx, cz) || 1
      const fx = cx / cd
      const fz = cz / cd
      const near = Math.hypot(cx, eye.y - 1, cz)
      const fade = near <= M.near[0] ? 0 : near >= M.near[1] ? 1 : (near - M.near[0]) / (M.near[1] - M.near[0])
      const col = hex(M.night.map((c, i) => c + (M.warm[i] - c) * 0.8 * lit))
      M.wisps.forEach(([toCam, side, y, w, h, a0], i) => {
        const m = it.wisps[i]
        const kk = toCam > 0 ? 1 + (M.thin - 1) * lit : 1 + (M.back - 1) * lit
        const a = Math.round(255 * Math.max(0, Math.min(1, a0 * kk * fade)))
        const on = a > 1
        if (m.visible !== on) m.visible = on
        if (!on) return
        const sd = (side + M.drift * Math.sin((t / M.period) * Math.PI * 2 + i * 1.7 + j * 2.3)) * it.r
        const tc = toCam * it.r
        m.position = [it.at[0] + fx * tc + fz * sd, y * it.r + 0.05 * Math.sin(t * 0.6 + i + j), it.at[2] + fz * tc - fx * sd]
        m.scale = [w * it.r, h * it.r, 1]
        m.lookAt([eye.x, eye.y, eye.z], "z")
        const q = a * 256 + Math.round(lit * 40)
        if (q !== it.q[i]) {
          it.q[i] = q
          m.material.color = col + a.toString(16).padStart(2, "0")
        }
      })
    })
  }
}
