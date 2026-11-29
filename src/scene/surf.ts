// Прибой (#126): волна бьётся о то, что стоит в воде. Гребень подошёл к скале, молу, бую — всплеск брызг
// вверх и кольцо пены расходится; у корабля — носовой бурун («ус» у форштевня) и шлепок брызг на гребне.
// Импульсы — по фазе общей волны (`waveAt`: локальный максимум высоты в точке), не по своей формуле, —
// прибой совпадает с водой. Всё — в пулах (по две яркости — в луче и без), числа в типизированных массивах,
// матрицы пишутся в один буфер: без аллокаций в кадре.
// Пена «в луче» лежит на пятне луча, а у `InstancedMesh` нет `renderPriority` (пятно рисуется поверх) —
// поэтому яркие кольца и бурун — пул обычных `Mesh` с `renderPriority` 5 (их в луче единицы), бледные
// и брызги (летят над пятном) — `InstancedMesh`.
// Брызги и кольца — общий пул на сцену (`surfOf`): кладут `Bay` (скалы, гавань) и `Ships` (шлепок у носа),
// двигает и рисует `Bay` раз в кадр. Бурун — `Bows`, ведёт `Ships`.
import { waveAt, type WavePoint } from "../core/wave"

/** Волна под брызгами и буруном — один объект на все кадры. */
const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }

/** Как выглядит прибой. Размеры — м в мире, время — с. */
export const SURF = {
  /** Пулов на сцену: брызги и кольца, в луче / без (кольцевой буфер: не хватило — затирается старое). */
  capacity: { spray: 192, sprayDim: 96, foam: 16, foamDim: 48 },
  /** Капля: радиус (× сила), с жизни, м/с² вниз. */
  drop: 0.26,
  dropLife: 1.25,
  gravity: 9.8,
  /** Кольцо пены: живёт, в последнюю долю жизни тонет под гребень (прозрачность у пула одна — тает так). */
  ringLife: 1.7,
  ringSink: 0.45,
  ringSinkFrom: 0.5,
  /** м над водой: сетка воды обновляется 30 Гц — запас, чтобы гребень не резал пену. */
  lift: 0.2,
  /** с ночи — наименьший промежуток между ударами в одной точке: тихо → шторм. */
  gapCalm: 2.4,
  gapStorm: 0.8,
  /** Цвета: в луче — светлее и теплее; без луча (тихий вечер, молния, гавань) — бледная голубоватая пена. */
  sprayLit: "#fff5e4e6",
  sprayDim: "#d4e4ff64",
  foamLit: "#e4f1ffe8",
  foamDim: "#dcebff3a",
  /** Порядок прозрачных у яркой пены (по умолчанию 4): после пятна луча — оно её не закрывает. */
  priority: 5,
}

/** Бурун у носа: «подушка» пены поперёк форштевня (корабли идут к камере — её и видно перед носом) и два
 *  коротких «уса» от неё в стороны-назад, на ходу — искры брызг у форштевня. Размеры — м до масштаба корабля. */
export const BOW = {
  /** Пятен на залив: по три на корабль; в луче — обычные меши (кораблей в луче немного). */
  capacity: 48,
  capacityLit: 12,
  /** Ус: длина (+ на полном ходу × доля скорости, + в шторм × ветер), ширина, угол от курса (рад). */
  length: 1.1,
  lengthRun: 1.3,
  lengthStorm: 0.6,
  width: 0.5,
  angle: 1.0,
  /** Подушка: поперёк курса `cushion` (+ `cushionRun` на ходу), вдоль — `cushionW`; м впереди форштевня. */
  cushion: 1.7,
  cushionRun: 0.7,
  cushionW: 0.55,
  ahead: 0.15,
  /** м над водой. */
  lift: 0.16,
  /** На гребне бурун вскидывается: ×(1 + pulse) и гаснет за `pulseFade` с. */
  pulse: 0.45,
  pulseFade: 0.5,
  /** Искры у форштевня на ходу (от `spitRun` доли хода): раз в `spitEvery` с ночи — `spit` капель. */
  spitRun: 0.12,
  spitEvery: 0.3,
  spit: 2,
  lit: "#d9ecfff0",
  dim: "#d8e8ff58",
}

/** Детерминированный «шум» от числа (без ГПСЧ и `Math.random`: та же ночь — те же брызги). */
const hash = (n: number): number => {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return s - Math.floor(s)
}

/** Мягкое кольцо пены контуром: прозрачный центр, кромка, внутрь — редкая пена. `thin` — бледный пул
 *  (без луча: берег, молы, буи): кромка втрое уже и без пены внутри — рябь на воде, а не «пузырь» (#183). */
const ringTexture = (thin = false): Texture => {
  const N = thin ? 64 : 48
  const w = thin ? 0.33 : 1
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      // кромка мягкая, внутрь — редкая пена (не чёткий «бублик»), к краю тает
      const ring = Math.max(0, 1 - Math.abs(r - 0.76) / ((r < 0.76 ? 0.3 : 0.14) * w)) ** 1.6
      const inner = !thin && r < 0.76 ? Math.max(0, 1 - Math.abs(r - 0.45) / 0.25) * 0.22 * (0.6 + 0.4 * Math.sin(Math.atan2(j - N / 2, i - N / 2) * 7)) : 0
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.min(1, ring + Math.max(0, inner)))
    }
  return Texture.fromPixels(N, N, px)
}

/** Ус буруна: вытянутая полоса пены, плотная кромка, к концам тает (симметрична — поворот не важен). */
const streakTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) / N - 0.5) * 2
      const v = ((j + 0.5) / N - 0.5) * 2
      const r = Math.hypot(u, v)
      const body = Math.max(0, 1 - r) ** 1.2
      const rim = Math.max(0, 1 - Math.abs(Math.abs(u) - 0.45) / 0.35)
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.min(1, body * (0.5 + 0.7 * rim)))
    }
  return Texture.fromPixels(N, N, px)
}

/** Матрица инстанса — один буфер на все записи (`setMatrixAt` копирует числа). */
const M: number[] = new Array<number>(16).fill(0)
M[15] = 1
/** Масштаб по осям, поворот вокруг вертикали на `yaw` (рад, нос — +z), сдвиг; column-major, как `Mat4.compose`. */
const place = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number): number[] => {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  M[0] = c * sx
  M[2] = -s * sx
  M[5] = sy
  M[8] = s * sz
  M[10] = c * sz
  M[12] = x
  M[13] = y
  M[14] = z
  return M
}

/** Общие массивы для сеттеров узла (они копируют числа, массив не держат). */
const P: [number, number, number] = [0, 0, 0]
const E: [number, number, number] = [0, 0, 0]
const S: [number, number, number] = [0, 0, 0]

/** Плоская пена на воде — пул мест: `put` ставит место `i`, `hide` прячет, `flush` — раз в кадр после правок.
 *  Два вида: `InstancedMesh` (много, один draw на 64) и пул `Mesh` с `renderPriority` (поверх пятна луча). */
interface Flat {
  readonly n: number
  put(i: number, x: number, y: number, z: number, sx: number, sz: number, yaw: number): void
  hide(i: number): void
  flush(): void
}

class InstFlat implements Flat {
  private mesh: InstancedMesh
  private dirty = false
  constructor(scene: Scene, geo: Geometry, mat: Material, name: string, readonly n: number) {
    this.mesh = new InstancedMesh(geo, n, { name, castShadows: false, material: mat })
    for (let i = 0; i < n; i++) this.mesh.hideAt(i)
    this.mesh.commit()
    scene.add(this.mesh)
  }
  put(i: number, x: number, y: number, z: number, sx: number, sz: number, yaw: number): void {
    this.mesh.setMatrixAt(i, place(x, y, z, sx, 1, sz, yaw))
    this.dirty = true
  }
  hide(i: number): void {
    this.mesh.hideAt(i)
    this.dirty = true
  }
  flush(): void {
    if (this.dirty) this.mesh.commit()
    this.dirty = false
  }
}

class MeshFlat implements Flat {
  private nodes: Mesh[] = []
  constructor(scene: Scene, mat: Material, name: string, readonly n: number) {
    for (let i = 0; i < n; i++) {
      const m = Mesh.plane({ name, normal: [0, 1, 0], material: mat, castShadows: false, renderPriority: SURF.priority })
      m.visible = false
      scene.add(m)
      this.nodes.push(m)
    }
  }
  put(i: number, x: number, y: number, z: number, sx: number, sz: number, yaw: number): void {
    const m = this.nodes[i]
    P[0] = x
    P[1] = y
    P[2] = z
    m.position = P
    E[1] = (yaw * 180) / Math.PI
    m.eulerAngles = E
    S[0] = sx
    S[1] = 1
    S[2] = sz
    m.scale = S
    if (!m.visible) m.visible = true
  }
  hide(i: number): void {
    if (this.nodes[i].visible) this.nodes[i].visible = false
  }
  flush(): void {}
}

/** Пул брызг: капли летят по баллистике и гаснут, сжимаясь (или ныряют под воду). */
class Drops {
  readonly mesh: InstancedMesh
  private n: number
  private next = 0
  private x: Float32Array
  private y: Float32Array
  private z: Float32Array
  private vx: Float32Array
  private vy: Float32Array
  private vz: Float32Array
  private floor: Float32Array
  private age: Float32Array
  private size: Float32Array
  private alive: Uint8Array
  private shown: Uint8Array

  constructor(scene: Scene, geo: Geometry, name: string, color: string, n: number) {
    this.n = n
    this.mesh = new InstancedMesh(geo, n, { name, castShadows: false, material: Material.unlit({ color, transparent: true }) })
    for (let i = 0; i < n; i++) this.mesh.hideAt(i)
    this.mesh.commit()
    scene.add(this.mesh)
    this.x = new Float32Array(n)
    this.y = new Float32Array(n)
    this.z = new Float32Array(n)
    this.vx = new Float32Array(n)
    this.vy = new Float32Array(n)
    this.vz = new Float32Array(n)
    this.floor = new Float32Array(n)
    this.age = new Float32Array(n)
    this.size = new Float32Array(n)
    this.alive = new Uint8Array(n)
    this.shown = new Uint8Array(n)
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void {
    const i = this.next
    this.next = (i + 1) % this.n
    this.x[i] = x
    this.y[i] = y
    this.z[i] = z
    this.vx[i] = vx
    this.vy[i] = vy
    this.vz[i] = vz
    this.floor[i] = y - 0.15
    this.age[i] = 0
    this.size[i] = size
    this.alive[i] = 1
  }

  clear(): void {
    this.alive.fill(0)
  }

  step(dt: number): void {
    let dirty = false
    for (let i = 0; i < this.n; i++) {
      if (this.alive[i]) {
        const a = (this.age[i] += dt) / SURF.dropLife
        this.vy[i] -= SURF.gravity * dt
        this.x[i] += this.vx[i] * dt
        this.y[i] += this.vy[i] * dt
        this.z[i] += this.vz[i] * dt
        if (a >= 1 || (this.vy[i] < 0 && this.y[i] < this.floor[i])) this.alive[i] = 0
        else {
          // летит — чуть вытянута вверх-вниз, к концу жизни сжимается
          const s = this.size[i] * (a < 0.55 ? 1 : 1 - (a - 0.55) / 0.45)
          this.mesh.setMatrixAt(i, place(this.x[i], this.y[i], this.z[i], s, s * 1.5, s, 0))
          this.shown[i] = 1
          dirty = true
          continue
        }
      }
      if (this.shown[i]) {
        this.mesh.hideAt(i)
        this.shown[i] = 0
        dirty = true
      }
    }
    if (dirty) this.mesh.commit()
  }
}

/** Пул колец пены: расходятся от `r0` до `r1` на воде (по `waveAt`), к концу тонут под гребень. */
class Rings {
  private flat: Flat
  private n: number
  private next = 0
  private x: Float32Array
  private z: Float32Array
  private r0: Float32Array
  private r1: Float32Array
  private age: Float32Array
  private alive: Uint8Array
  private shown: Uint8Array

  constructor(flat: Flat) {
    this.flat = flat
    const n = (this.n = flat.n)
    this.x = new Float32Array(n)
    this.z = new Float32Array(n)
    this.r0 = new Float32Array(n)
    this.r1 = new Float32Array(n)
    this.age = new Float32Array(n)
    this.alive = new Uint8Array(n)
    this.shown = new Uint8Array(n)
  }

  add(x: number, z: number, r0: number, r1: number): void {
    const i = this.next
    this.next = (i + 1) % this.n
    this.x[i] = x
    this.z[i] = z
    this.r0[i] = r0
    this.r1[i] = r1
    this.age[i] = 0
    this.alive[i] = 1
  }

  clear(): void {
    this.alive.fill(0)
  }

  step(dt: number, t: number, wind: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.alive[i]) {
        const a = (this.age[i] += dt) / SURF.ringLife
        if (a >= 1) this.alive[i] = 0
        else {
          const e = 1 - (1 - a) * (1 - a)
          const r = this.r0[i] + (this.r1[i] - this.r0[i]) * e
          const sink = a < SURF.ringSinkFrom ? 0 : ((a - SURF.ringSinkFrom) / (1 - SURF.ringSinkFrom)) * SURF.ringSink
          const y = waveAt(this.x[i], this.z[i], t, wind, wp).y + SURF.lift - sink
          this.flat.put(i, this.x[i], y, this.z[i], r * 2, r * 2, 0)
          this.shown[i] = 1
          continue
        }
      }
      if (this.shown[i]) {
        this.flat.hide(i)
        this.shown[i] = 0
      }
    }
    this.flat.flush()
  }
}

/** Где гребень в точке: прошлая высота, рос ли, когда был удар, огибающая высоты (для силы удара). */
export type Crest = { py: number; up: boolean; last: number; env: number; init: boolean }
export const crestState = (): Crest => ({ py: 0, up: false, last: -1e9, env: 0.05, init: false })

/** Гребень подошёл: высота воды `y` в точке перестала расти (локальный максимум) и с прошлого удара прошло
 *  не меньше `gap` с ночи. Возвращает силу гребня 0…1 (его высота к огибающей) или −1 — не удар. */
export const crestHit = (c: Crest, y: number, t: number, gap: number): number => {
  if (!c.init || t < c.last) {
    c.init = true
    c.py = y
    c.up = false
    c.last = Math.min(c.last, t - gap)
    return -1
  }
  if (y === c.py) return -1
  const up = y > c.py
  const peak = c.py
  c.env = Math.max(c.env * 0.995, Math.abs(y))
  let hit = -1
  if (c.up && !up && peak > -0.25 * c.env && t - c.last >= gap) {
    c.last = t
    hit = Math.max(0, Math.min(1, 0.5 + (0.5 * peak) / c.env))
  }
  c.up = up
  c.py = y
  return hit
}

/** Промежуток между ударами в одной точке при ветре `wind`. */
export const surfGap = (wind: number): number => SURF.gapCalm + (SURF.gapStorm - SURF.gapCalm) * Math.max(0, Math.min(1, wind))

/** Брызги и кольца пены на всю сцену. */
export class Surf {
  readonly scene: Scene
  private spray: Drops
  private sprayDim: Drops
  private foam: Rings
  private foamDim: Rings
  /** Номер всплеска — из него «шум» капель (новая ночь — с нуля). */
  private seq = 0

  constructor(scene: Scene) {
    this.scene = scene
    const drop = Geometry.sphere({ radius: 1, widthSegments: 6, heightSegments: 4 })
    const plane = Geometry.plane({ normal: [0, 1, 0] })
    const tex = ringTexture()
    const c = SURF.capacity
    this.spray = new Drops(scene, drop, "surf-spray", SURF.sprayLit, c.spray)
    this.sprayDim = new Drops(scene, drop, "surf-spray-dim", SURF.sprayDim, c.sprayDim)
    this.foam = new Rings(new MeshFlat(scene, Material.unlit({ color: SURF.foamLit, map: tex, transparent: true }), "surf-foam", c.foam))
    this.foamDim = new Rings(new InstFlat(scene, plane, Material.unlit({ color: SURF.foamDim, map: ringTexture(true), transparent: true }), "surf-foam-dim", c.foamDim))
  }

  /** Новая ночь: прибоя нет. */
  clear(): void {
    this.seq = 0
    this.spray.clear()
    this.sprayDim.clear()
    this.foam.clear()
    this.foamDim.clear()
  }

  /** Всплеск о препятствие у (`x`, `z`) на воде `y`: `n` капель с кромки радиуса `r`, вверх на `up` м/с
   *  (± разброс) и наружу на `out` м/с; `size` — радиус капли; `lit` — в луче (светлые) или бледные.
   *  `dirX/dirZ` — куда сильнее бьёт (единичный, 0 — по кругу), `spread` — 0…1, насколько веер. */
  burst(x: number, y: number, z: number, r: number, n: number, up: number, out: number, size: number, lit: boolean, dirX = 0, dirZ = 0, spread = 1): void {
    const pool = lit ? this.spray : this.sprayDim
    const base = ++this.seq * 31.7
    const a0 = Math.atan2(dirX, dirZ)
    for (let k = 0; k < n; k++) {
      const h1 = hash(base + k * 1.37)
      const h2 = hash(base + k * 2.71 + 5.1)
      const h3 = hash(base + k * 4.13 + 9.7)
      const a = dirX === 0 && dirZ === 0 ? (k / n) * Math.PI * 2 + h1 * 0.8 : a0 + (h1 - 0.5) * Math.PI * 2 * spread
      const sx = Math.sin(a)
      const sz = Math.cos(a)
      const o = out * (0.4 + 0.6 * h2)
      pool.add(x + sx * r, y + 0.1, z + sz * r, sx * o, up * (0.55 + 0.45 * h3), sz * o, size * (0.6 + 0.4 * h2))
    }
  }

  /** Кольцо пены у (`x`, `z`): расходится от `r0` до `r1` м. */
  ring(x: number, z: number, r0: number, r1: number, lit: boolean): void {
    ;(lit ? this.foam : this.foamDim).add(x, z, r0, r1)
  }

  /** Раз в кадр: капли летят, кольца расходятся (`dt` — с кадра, `t`/`wind` — для волны под кольцом). */
  step(dt: number, t: number, wind: number): void {
    const d = Math.min(dt, 0.1)
    this.spray.step(d)
    this.sprayDim.step(d)
    this.foam.step(d, t, wind)
    this.foamDim.step(d, t, wind)
  }
}

let shared: Surf | null = null
/** Общий прибой сцены: создаётся по первому зову (`Bay` или `Ships`), дальше тот же. */
export const surfOf = (scene: Scene): Surf => (shared && shared.scene === scene ? shared : (shared = new Surf(scene)))

/** Носовой бурун всех кораблей: два уса и подушка на корабль, по две яркости (в луче / без). `begin` — раз
 *  в кадр до кораблей, `bow` — на каждый идущий, `end` — после (прячет пустые места). */
export class Bows {
  private lit: Flat
  private dim: Flat
  private nLit = 0
  private nDim = 0
  private shownLit = 0
  private shownDim = 0
  /** Гребень у носа и вскид уса — по id корабля (запись заводится раз на корабль). */
  private crests = new Map<number, Crest & { pulse: number; spit: number }>()

  constructor(scene: Scene) {
    const tex = streakTexture()
    this.lit = new MeshFlat(scene, Material.unlit({ color: BOW.lit, map: tex, transparent: true }), "ship-bow", BOW.capacityLit)
    this.dim = new InstFlat(scene, Geometry.plane({ normal: [0, 1, 0] }), Material.unlit({ color: BOW.dim, map: tex, transparent: true }), "ship-bow-dim", BOW.capacity)
  }

  clear(): void {
    this.crests.clear()
  }

  begin(): void {
    this.nLit = 0
    this.nDim = 0
  }

  /** Корабль `id` у (`x`, `z`) курсом `h` (рад, нос — +z): `bow` — м от центра до форштевня, `size` —
   *  масштаб, `run` — доля полного хода 0…1, `lit` — в луче. Гребень у носа на ходу в ветер — шлепок
   *  брызг в общий `surf`. `dt` — с кадра (гаснет вскид). */
  bow(id: number, x: number, z: number, h: number, bow: number, size: number, run: number, lit: boolean, t: number, wind: number, dt: number, surf: Surf): void {
    const fx = Math.sin(h)
    const fz = Math.cos(h)
    const bx = x + fx * bow
    const bz = z + fz * bow
    const y = waveAt(bx, bz, t, wind, wp).y
    let c = this.crests.get(id)
    if (!c) this.crests.set(id, (c = { ...crestState(), pulse: 0, spit: -1e9 }))
    c.pulse = Math.max(0, c.pulse - Math.min(dt, 0.1) / BOW.pulseFade)
    if (t < c.spit) c.spit = -1e9
    const hit = crestHit(c, y, t, surfGap(wind) * 0.8)
    if (hit >= 0 && run > 0.25) {
      c.pulse = 1
      // шлепок: нос врезался в гребень — брызги вперёд-в стороны, в шторм выше
      if (wind > 0.3) {
        const n = Math.round(3 + 6 * wind * run)
        surf.burst(bx, y, bz, 0.3 * size, n, (2 + 3.5 * wind) * (0.6 + 0.4 * hit), 1.4 + 1.4 * wind, SURF.drop * (0.7 + 0.5 * wind), lit, fx, fz, 0.35)
      }
    } else if (run > BOW.spitRun && t - c.spit >= BOW.spitEvery) {
      // на ходу у форштевня всё время искрит — мелкие капли в стороны (на дальнем корабле пену плоско не видно)
      c.spit = t
      surf.burst(bx, y, bz, 0.25 * size, BOW.spit, 1.2 + 1.6 * run + 1.5 * wind, 0.9 + 0.8 * run, SURF.drop * 0.6, lit, fx, fz, 0.5)
    }
    const flat = lit ? this.lit : this.dim
    const at = lit ? this.nLit : this.nDim
    if (at + 3 > flat.n) return
    const k = (1 + BOW.pulse * c.pulse * c.pulse) * size
    const len = (BOW.length + BOW.lengthRun * run + BOW.lengthStorm * wind) * k
    const w = BOW.width * size * (0.85 + 0.3 * run)
    const yy = y + BOW.lift
    // подушка поперёк форштевня, чуть впереди — у идущего к камере её и видно
    const cw = (BOW.cushion + BOW.cushionRun * run) * k
    const cx = bx + fx * BOW.ahead * size
    const cz = bz + fz * BOW.ahead * size
    flat.put(at, cx, yy + 0.01, cz, cw, BOW.cushionW * k, h)
    // усы: от краёв подушки назад-наружу, повернуты на ±angle от курса
    for (let s = -1; s <= 1; s += 2) {
      const yaw = h - s * BOW.angle
      const ex = cx + fz * s * cw * 0.4
      const ez = cz - fx * s * cw * 0.4
      flat.put(at + (s < 0 ? 1 : 2), ex - Math.sin(yaw) * len * 0.45, yy, ez - Math.cos(yaw) * len * 0.45, w, len, yaw)
    }
    if (lit) this.nLit += 3
    else this.nDim += 3
  }

  end(): void {
    for (let i = this.nLit; i < this.shownLit; i++) this.lit.hide(i)
    for (let i = this.nDim; i < this.shownDim; i++) this.dim.hide(i)
    this.lit.flush()
    this.dim.flush()
    this.shownLit = this.nLit
    this.shownDim = this.nDim
  }
}
