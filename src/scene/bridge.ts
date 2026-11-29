// Мостик (#103) — только для ролика: камера в рубке лодки пролога за мокрым стеклом. Включает точка входа
// `video/bridge.ts` (`VIDEO.bridge = true` в `core/video.ts` до `boot()`), публикуемая игра (`main.ts`) его не видит.
// Пролог (`intro.ts`) тот же: лодка в тумане идёт на скалу, маяк загорается, луч показывает скалу, лодка
// отворачивает. В режиме мостика камера до взлёта чайки — в рубке, взгляд вперёд через окно; потом
// вылетает из окна за чайкой к фонарю, как в обычном прологе.
// Интерьер — в единицах модели лодки (`hero.ts`, нос — +z, до масштаба `BOAT_LOOK.size`): наружные стенки и
// окна рубки прячем (из рубки они закрывают вид), вместо них — рама окна, пульт, штурвал, компас и стекло
// с каплями. Штурвал крутится с поворотом лодки, капли вспыхивают, когда луч рядом.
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
  wheel: { at: [-0.2, 0.8, 0.14] as [number, number, number], r: 0.1, spin: 9 },
  compass: { at: [0.36, 0.81, 0.34] as [number, number, number] },
  wood: "#2a1d14",
  brass: "#8a6a34",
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

  // штурвал: обод, ступица, восемь спиц с рукоятями; крутится вокруг оси на нас
  const wheel = new Node()
  wheel.name = "bridge-wheel"
  wheel.position = R.wheel.at
  const r = R.wheel.r
  wheel.add(Mesh.from(torus(r, 0.012, 28, 8), { name: "bridge-wheel-rim", material: wood, castShadows: false, receiveShadows: false }))
  wheel.add(Mesh.cylinder({ name: "bridge-wheel-hub", radius: 0.025, edges: 12, scale: [1, 0.03, 1], eulerAngles: [90, 0, 0], material: brass, castShadows: false }))
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 360
    const spoke = new Node()
    spoke.eulerAngles = [0, 0, a]
    spoke.add(box("bridge-wheel-spoke", wood, [0, (r + 0.035) / 2, 0], [0.012, r + 0.035, 0.012]))
    spoke.add(box("bridge-wheel-handle", wood, [0, r + 0.05, 0], [0.018, 0.04, 0.018]))
    wheel.add(spoke)
  }
  node.add(wheel)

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
