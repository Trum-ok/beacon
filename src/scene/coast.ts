// Берега залива — декорация за игровой зоной: тёмные мысы по левому и правому краю кадра уходят к
// горизонту, на дальнем мысу — тёплые огоньки деревни. Без них ночной кадр читался как открытое море.
// Это не скалы-препятствия (`bay.ts`): те видны только в луче и стоят внутри `BAY`, берега — далеко
// за ним, по краям кадра. В тумане тонут (туман сцены по высоте + огни гаснут сами), вспышка молнии
// прореживает туман и высвечивает их силуэтом на белёсом небе, на рассвете — тёплые в дымке.
// Дёшево для телефона: оба мыса — одна сетка (плоские грани, без теней), огни — одна `InstancedMesh`.
// Форма — по фиксированной хеш-функции, без `Math.random`: кадр тот же на любом сиде.
import { flash, nightTime, phase, stage, weather } from "../core/state"
import { nearShore } from "./nearshore"
import { ATMOS } from "./world"

type V3 = [number, number, number]
type Rgb = [number, number, number]

/** Мыс одной стороны (`side`: −1 слева, +1 справа). Береговая линия идёт от `zNear` (за камерой)
 *  к мысу на `zTip`, от воды `xNear` → `xTip` (по модулю); суша тянется наружу на `depth` м. Ближний
 *  конец — у края акватории (`BAY` ±34): ближний берег (`nearshore.ts`) загибается к нему по низу кадра,
 *  и залив читается бухтой (#132). Кончики (`zTip`, `xTip`) не двигать — на дальнем мысу маяк.
 *  Высота гребня — `hNear` у ближнего конца, `hTip` у мыса (камера на 15,5 м: выше — над горизонтом). */
const CAPES = [
  { side: -1, zNear: 30, zTip: -380, xNear: 40, xTip: 74, depth: 260, hNear: 25, hTip: 7, seed: 3 },
  { side: 1, zNear: 30, zTip: -310, xNear: 41, xTip: 84, depth: 260, hNear: 22, hTip: 6, seed: 11 },
]

/** Бухточки по шуму (±м) — у ближнего конца мыса тише (`calm` доля до `u` = `from`…`to`): там его урез
 *  стыкуется с ближним берегом (`nearshore.ts`, изгиб `BEND`) и не должен выйти в акваторию `BAY`. */
const COVES = { amp: 14, calm: 0.25, from: 0.08, to: 0.28 }

/** Сетка мыса: шагов вдоль берега и поперёк (от воды вглубь). */
const GRID = { along: 30, across: 7 }

/** Цвет силуэта: ночь — тёмно-синий (темнее тумана и неба), рассвет — тёплый сиреневый в дымке. */
const LOOK = {
  night: [24, 32, 60] as Rgb,
  dawn: [112, 92, 108] as Rgb,
  roughness: 1,
  /** На пике вспышки цвет × (1 − это). */
  flashDark: 0.85,
  /** В густом тумане цвет на столько уходит к оттенку тумана (0…1). */
  fogSink: 0.7,
}

/** Огни деревни: где (мыс, доля пути к мысу 0…1, доля вглубь 0…1, над склоном, м), размер и свет.
 *  `glow` — HDR (линейный) тёплый, под bloom; `fog*` — с какой плотности тумана гаснут и насколько;
 *  `dawn` — на рассвете яркость × это (ещё горят в дымке). */
const LIGHTS = {
  at: [
    [0, 0.86, 0.05, 1.2], [0, 0.88, 0.1, 2.4], [0, 0.9, 0.04, 0.9], [0, 0.83, 0.13, 3.6],
    [0, 0.92, 0.08, 1.6], [0, 0.8, 0.07, 1.4], [0, 0.85, 0.18, 4.4],
    [1, 0.9, 0.06, 1.2], [1, 0.87, 0.12, 2.2], [1, 0.93, 0.09, 1.0],
  ] as [number, number, number, number][],
  size: 2.8,
  glow: [6, 2.6, 0.7] as Rgb,
  fogFrom: 0.3,
  fogTo: 0.65,
  fogDim: 0.92,
  dawn: 0.45,
  /** Рассвет на ночи — с этой секунды ночи (`dawn` из `core/night.ts` — 160 с) за столько с. */
  dawnFrom: 156,
  dawnTime: 8,
}

/** Детерминированный шум 0…1 по целым координатам. */
const hash = (i: number, j: number, s: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}

/** Гладкий шум по вещественным координатам (билинейно между узлами). */
const noise = (x: number, y: number, s: number): number => {
  const i = Math.floor(x), j = Math.floor(y)
  const fx = x - i, fy = y - j
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (t: number): number => {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}

type Cape = (typeof CAPES)[number]

/** Точка мыса при `u` (0 — ближний конец, 1 — мыс) и `v` (0 — у воды, 1 — вглубь). */
const capePoint = (c: Cape, u: number, v: number): V3 => {
  const z = c.zNear + (c.zTip - c.zNear) * u
  // береговая линия: плавно от xNear к xTip, с бухточками по шуму
  const coves = COVES.calm + (1 - COVES.calm) * smooth((u - COVES.from) / (COVES.to - COVES.from))
  const shore = c.xNear + (c.xTip - c.xNear) * u + (noise(u * 7, 0.5, c.seed) - 0.5) * COVES.amp * coves
  // мыс скругляется: у самого конца вода подходит ближе к гребню
  const x = c.side * (shore + v * v * c.depth)
  const ridge = c.hNear + (c.hTip - c.hNear) * Math.pow(u, 0.8)
  // профиль поперёк: обрыв у воды, гребень на ~0,3, дальше пологие холмы
  const rise = smooth(v / 0.3)
  const hills = 0.75 + 0.5 * noise(u * 9, v * 4, c.seed + 1)
  const tipFade = 1 - smooth((u - 0.9) / 0.1)
  const y = -2 + (ridge * hills + 2) * rise * tipFade
  return [x, v === 0 ? -2 : y, z]
}

/** Сетка обоих мысов — плоские грани (вершины на грань: low-poly, как пак). */
const coastGeometry = (): Geometry => {
  const pos: number[] = []
  const nrm: number[] = []
  const tri = (a: V3, b: V3, c: V3): void => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    // грань — лицом вверх (обход для обеих сторон разный)
    if (ny < 0) {
      ;[b, c] = [c, b]
      nx = -nx, ny = -ny, nz = -nz
    }
    const m = Math.hypot(nx, ny, nz) || 1
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2])
      nrm.push(nx / m, ny / m, nz / m)
    }
  }
  for (const c of CAPES) {
    const P: V3[][] = []
    for (let i = 0; i <= GRID.along; i++) {
      const row: V3[] = []
      for (let j = 0; j <= GRID.across; j++) row.push(capePoint(c, i / GRID.along, j / GRID.across))
      P.push(row)
    }
    for (let i = 0; i < GRID.along; i++)
      for (let j = 0; j < GRID.across; j++) {
        const a = P[i][j], b = P[i + 1][j], d = P[i][j + 1], e = P[i + 1][j + 1]
        if ((i + j) % 2) (tri(a, b, e), tri(a, e, d))
        else (tri(a, b, d), tri(b, e, d))
      }
  }
  const n = pos.length / 3
  const idx = new Uint16Array(n)
  for (let i = 0; i < n; i++) idx[i] = i
  return new Geometry(new Float32Array(pos), new Float32Array(nrm), idx, new Float32Array(n * 2))
}

const hex = (c: readonly number[]): string =>
  "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")

let made = false

/** Берега залива и огни деревни: добавляет в сцену и сам ведёт их вид по погоде, вспышке и рассвету
 *  (`effect` на signal'ах ядра — только читает). Зовёт `createWorld()` (`world.ts`) один раз. */
export const coast = (scene: Scene): void => {
  if (made) return
  made = true
  nearShore(scene)
  const land = Material.lit({ color: hex(LOOK.night), roughness: LOOK.roughness })
  const mesh = Mesh.from(coastGeometry(), { name: "coast", material: land, castShadows: false })

  const glow = Material.lit({ color: "#000000", emissive: LIGHTS.glow })
  const lights = new InstancedMesh(Geometry.sphere({ radius: 0.5, widthSegments: 6, heightSegments: 4 }), LIGHTS.at.length, {
    name: "coast-lights",
    castShadows: false,
  })
  lights.material = glow
  LIGHTS.at.forEach(([ci, u, v, up], i) => {
    const p = capePoint(CAPES[ci], u, v)
    lights.setAt(i, { position: [p[0], p[1] + up, p[2]], scale: LIGHTS.size * (0.8 + 0.4 * hash(i, 7, 1)) })
  })
  lights.commit()
  scene.add(mesh, lights)

  // `set('emissive', [..])` берёт ЛИНЕЙНЫЙ цвет, а опция — оттенок в sRGB × множитель: перевести раз
  const peak = Math.max(...LIGHTS.glow)
  const linear = LIGHTS.glow.map((c) => peak * Math.pow(c / peak, 2.2))
  let landKey = ""
  let glowKey = -1
  effect(() => {
    const fog = weather.value.fog
    const t = nightTime.value
    const ph = phase.value
    const fl = Math.round(clamp01(flash.value) * 10) / 10
    const dawn = ph === "dawn" ? 1 : smooth((t - LIGHTS.dawnFrom) / LIGHTS.dawnTime)
    // вспышка заливает небо и туман белым, а свет молнии высветлил бы и берег — темним его, чтобы мысы
    // проступили чёрным силуэтом
    // в тумане мыс тонет: цвет уходит к оттенку тумана этапа (туман сцены по высоте один не справляется —
    // гребни выше его плотного слоя)
    const sink = LOOK.fogSink * smooth((fog - LIGHTS.fogFrom) / (LIGHTS.fogTo - LIGHTS.fogFrom))
    const tint = ATMOS[stage.value].fog
    const col = LOOK.night.map((c, i) => {
      const base = c + (LOOK.dawn[i] - c) * dawn
      return (base + (tint[i] - base) * sink) * (1 - LOOK.flashDark * fl)
    })
    const key = hex(col)
    if (key !== landKey) {
      landKey = key
      land.color = key
    }
    const dim = 1 - LIGHTS.fogDim * smooth((fog - LIGHTS.fogFrom) / (LIGHTS.fogTo - LIGHTS.fogFrom))
    // на вспышке огни деревни тонут в её свете
    const k = Math.round(dim * (1 - (1 - LIGHTS.dawn) * dawn) * (1 - fl) * 50) / 50
    if (k !== glowKey) {
      glowKey = k
      glow.set("emissive", linear.map((c) => c * k))
    }
  })
}
