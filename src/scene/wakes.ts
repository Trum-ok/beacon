// Кильватер кораблей (#127): след пены по пройденному пути в мировых координатах — видно, куда корабль
// повернул к свету. Пятна-овалы кладутся за кормой через каждые `WAKE.gap` м пути, лежат на воде
// (`waveAt`) и со временем расходятся и тают. Две `InstancedMesh` на весь залив (ярко — в луче, тускло —
// потерянный дрейфует): два draw call на все корабли, без мешей посреди ночи. Ведёт `Ships` (ships.ts).
// Плюс текстура ходовых огней `lightTexture` — ядро и мягкий ореол под bloom.
import { waveAt, type WavePoint } from "../core/wave"

/** Волна под пятном — один объект на всех (без аллокаций в кадре). */
const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }

type V3 = [number, number, number]

/** Как выглядит след. Ширина и длина пятна — м в мире; `grow` — во сколько раз расходится к концу жизни. */
export const WAKE = {
  /** м пути между пятнами (пятно длиннее шага — лента сплошная). */
  gap: 1.1,
  /** с — сколько живёт пятно: длина следа ≈ скорость × life (#167: вдвое короче — след у кормы, а не
   *  на ползалива; облик тот же — расходится и тает по доле жизни). */
  life: 3.5,
  /** у вставшего в гавань его пятна тают во столько раз быстрее. */
  dockFade: 4,
  width: 2.6,
  length: 3.4,
  grow: 1.9,
  /** м над водой (сетка воды обновляется 30 Гц — запас, чтобы гребень не резал пятно). */
  lift: 0.14,
  /** Прозрачность: в луче / потерянный. */
  bright: "#f2f9ffc8",
  dim: "#dcecff50",
  /** Пятен на залив в каждой ленте (кольцевой буфер; не хватило — затирается самое старое). */
  capacity: { bright: 128, dim: 48 },
}

/** Мягкий овал пены: плотнее к краям поперёк (две кромки расходящегося следа), к концам тает. */
const wakeTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) / N - 0.5) * 2
      const v = ((j + 0.5) / N - 0.5) * 2
      const r = Math.hypot(u, v)
      const body = Math.max(0, 1 - r) ** 1.5
      const rim = Math.max(0, 1 - Math.abs(Math.abs(u) - 0.55) / 0.3) * Math.max(0, 1 - Math.abs(v)) ** 0.7
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.min(1, 0.55 * body + 0.75 * rim * body ** 0.3))
    }
  return Texture.fromPixels(N, N, px)
}

/** Огонёк с ореолом (плоскость к камере): яркое ядро и мягкий спад — под bloom читается издалека. */
export const lightTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      const core = r < 0.2 ? 1 : Math.max(0, 1 - (r - 0.2) / 0.1)
      const halo = Math.max(0, 1 - r) ** 1.8 * 0.6
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.min(1, core + halo))
    }
  return Texture.fromPixels(N, N, px)
}

type Dot = { x: number; z: number; yaw: number; born: number; ship: number; scale: number }
type Lane = { mesh: InstancedMesh; dots: (Dot | null)[]; next: number; shown: boolean[] }

/** Следы всех кораблей. `trail` — каждый кадр на каждый идущий корабль, `draw` — раз в кадр после них. */
export class Wakes {
  private lanes: Record<"bright" | "dim", Lane>
  /** Где корабль положил последнее пятно и когда стал «в гавани» (−1 — нет). */
  private last = new Map<number, { x: number; z: number; docked: number }>()

  constructor(scene: Scene) {
    const tex = wakeTexture()
    const geo = Geometry.plane({ normal: [0, 1, 0] })
    const lane = (name: string, color: string, n: number): Lane => {
      const mesh = new InstancedMesh(geo, n, { name, castShadows: false, material: Material.unlit({ color, map: tex, transparent: true }) })
      for (let i = 0; i < n; i++) mesh.hideAt(i)
      mesh.commit()
      scene.add(mesh)
      return { mesh, dots: new Array<Dot | null>(n).fill(null), next: 0, shown: new Array<boolean>(n).fill(false) }
    }
    this.lanes = {
      bright: lane("ship-wake", WAKE.bright, WAKE.capacity.bright),
      dim: lane("ship-wake-dim", WAKE.dim, WAKE.capacity.dim),
    }
  }

  /** Новая ночь: следов нет. */
  clear(): void {
    this.last.clear()
    for (const l of Object.values(this.lanes)) {
      l.dots.fill(null)
      l.next = 0
    }
  }

  /** Корабль `id` у точки (`x`, `z`) с курсом `h` (рад, нос — +z). `mode`: `bright` — в луче, `dim` —
   *  дрейфует, `none` — не оставляет следа (в гавани его след тает быстрее, разбит — просто тает).
   *  `stern` — м от центра до кормы, `size` — ширина следа × (по масштабу корабля). */
  trail(id: number, x: number, z: number, h: number, mode: "bright" | "dim" | "none", stern: number, size: number, t: number, docked: boolean): void {
    let p = this.last.get(id)
    if (!p) this.last.set(id, (p = { x, z, docked: -1 }))
    if (docked && p.docked < 0) p.docked = t
    if (mode === "none") {
      p.x = x
      p.z = z
      return
    }
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < WAKE.gap) return
    // шаг — ровно по пути: при большом кадре кладём несколько пятен вдоль хорды
    const n = Math.min(4, Math.floor(d / WAKE.gap))
    const sx = Math.sin(h)
    const cz = Math.cos(h)
    const lane = this.lanes[mode]
    for (let k = 1; k <= n; k++) {
      const f = (k * WAKE.gap) / d
      const px = p.x + (x - p.x) * f
      const pz = p.z + (z - p.z) * f
      lane.dots[lane.next] = { x: px - sx * stern, z: pz - cz * stern, yaw: h, born: t, ship: id, scale: size }
      lane.next = (lane.next + 1) % lane.dots.length
    }
    p.x += (x - p.x) * ((n * WAKE.gap) / d)
    p.z += (z - p.z) * ((n * WAKE.gap) / d)
  }

  /** Пятна — на воду, по возрасту: расходятся вширь, к концу жизни тают (сжимаются). */
  draw(t: number, wind: number): void {
    for (const lane of Object.values(this.lanes)) {
      const { mesh, dots, shown } = lane
      let dirty = false
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i]
        let a = d ? (t - d.born) / WAKE.life : 2
        if (d) {
          const p = this.last.get(d.ship)
          if (p && p.docked >= 0 && t > p.docked) a += ((t - p.docked) * (WAKE.dockFade - 1)) / WAKE.life
        }
        if (!d || a >= 1 || a < 0) {
          if (d) dots[i] = null
          if (shown[i]) {
            mesh.hideAt(i)
            shown[i] = false
            dirty = true
          }
          continue
        }
        // свежее пятно у кормы узкое, дальше расходится; тает — сужается по длине и ширине
        const fade = 1 - a * a * a
        const head = Math.min(1, a * 10)
        const w = WAKE.width * d.scale * (0.55 + (WAKE.grow - 0.55) * Math.sqrt(a)) * fade * (0.6 + 0.4 * head)
        const l = WAKE.length * d.scale * (0.8 + 0.4 * a) * fade
        const y = waveAt(d.x, d.z, t, wind, wp).y + WAKE.lift
        const s: V3 = [w, 1, l]
        mesh.setAt(i, { position: [d.x, y, d.z], rotation: Quat.fromEuler(0, (d.yaw * 180) / Math.PI, 0), scale: s })
        shown[i] = true
        dirty = true
      }
      if (dirty) mesh.commit()
    }
  }
}
