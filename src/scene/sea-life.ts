// Морская жизнь на фоне: редкие сцены вдали, ни на что в игре не влияют — залив живёт сам.
// За ночь три сцены по сиду: в тихо кит выпрыгивает из воды и падает на бок с брызгами; в дождь — кит
// всплывает, пускает фонтан и уходит, показав хвост, и стайка дельфинов прыгает дугами. В тумане и шторм
// их не видно (и не до них), в паузе всё стоит. Формы — простые (капли-сферы, пластины), без теней;
// брызги — пул сфер, летят по баллистике и тают (уменьшаются), пенный круг расходится и уходит под воду.
// Место сцены выбирается в момент старта вдали от кораблей, скал и ворот (`pick`): кит не выныривает
// из корпуса и не падает на него.
import { clock } from "../core/clock"
import { bus, evt, type Stage } from "../core/events"
import { phase, stage } from "../core/state"
import { foamTexture, GATE, GATE_RADIUS, rng, rocks } from "./bay"
import { boatsNow } from "./ships"

/** Расписание и места сцен. Время — игровые секунды ночи; x, z — метры (z < 0 — к горизонту). */
export const SEA = {
  /** Сцены ночи: этап, окно времени, какие могут быть, где (полоса по x — по модулю, по z). В дождь туман
   *  гуще — сцены ближе, по бокам залива. */
  plan: [
    { stage: "calm", at: [10, 15], kinds: ["breach"], x: [20, 30], z: [-64, -76] },
    { stage: "rain", at: [62, 67], kinds: ["spout", "dolphins"], x: [16, 24], z: [-38, -48] },
    { stage: "rain", at: [74, 77], kinds: ["spout", "dolphins"], x: [16, 24], z: [-38, -48] },
  ] as { stage: Stage; at: number[]; kinds: Kind[]; x: number[]; z: number[] }[],
  /** Кит: прыжок — длительность в воздухе, с; высота, м; спина с фонтаном — с до нырка, длительность нырка. */
  breach: { time: 3.8, height: 10, drift: 7 },
  spout: { surface: 1.6, blow: [1.4, 3.6], dive: 5.2, end: 8.4 },
  /** Дельфины: сколько, прыжков у каждого, длина и высота дуги, м, длительность, с, сдвиг между ними, с. */
  dolphins: { n: 3, hops: 2, len: 7, height: 2.6, time: 1.15, stagger: 0.32 },
  /** Пул брызг и гравитация, м/с². */
  drops: 110,
  gravity: 14,
  /** Место сцены выбирается в момент старта: из `tries` мест по сиду (в полосе своего этапа, обе стороны)
   *  — то, где путь зверя дальше всего от кораблей (с их ходом на время сцены), скал и ворот гавани.
   *  `clear`, м — от центра зверя до центра корабля: хватает, чтобы кит (~18 м) не задел корпус. */
  tries: 16,
  clear: { breach: 16, spout: 16, dolphins: 9 } as Record<Kind, number>,
  /** м — насколько меньше зазор до неподвижного (скалы, ворота гавани), чем до корабля. */
  still: 6,
}

type Kind = "breach" | "spout" | "dolphins"

/** Где центр зверя через `t` с от начала сцены: тот же путь, что рисуют `breach` / `spout` / `leap`. */
const pathAt = (kind: Kind, x: number, z: number, dir: number, t: number, out: [number, number] = [0, 0]): [number, number] => {
  if (kind === "dolphins") {
    const D = SEA.dolphins
    const along = Math.min(t / D.time, D.hops) * D.len
    out[0] = x + dir * along
    out[1] = z
    return out
  }
  const yaw = ((kind === "breach" ? 70 : 80) * dir * Math.PI) / 180
  const fwd = kind === "breach" ? SEA.breach.drift * Math.min(1, t / SEA.breach.time) : 1.1 * t
  out[0] = x + Math.sin(yaw) * fwd
  out[1] = z + Math.cos(yaw) * fwd
  return out
}

/** Скретч для сеттеров узлов: SDK копирует компоненты сразу (`cx/cy/cz`), массив не хранит. */
const V3: [number, number, number] = [0, 0, 0]
const v3 = (x: number, y: number, z: number): [number, number, number] => {
  V3[0] = x
  V3[1] = y
  V3[2] = z
  return V3
}
/** Ключи фонтанов `spout` — без склейки строк каждый кадр. */
const BLOW_KEYS = SEA.spout.blow.map((_, i) => "blow" + i)
/** Доли прыжка кита: струи простыни при выходе из воды, вода с тела в воздухе; с после нырка — капель с хвоста. */
const SHEET = [0.1, 0.15, 0.2, 0.26, 0.32]
const SHEET_KEYS = SHEET.map((_, i) => "sheet" + i)
const STREAM = [0.4, 0.5, 0.6]
const STREAM_KEYS = STREAM.map((_, i) => "stream" + i)
const DRIP = [0.9, 1.4, 1.9]
const DRIP_KEYS = DRIP.map((_, i) => "drip" + i)
/** Ключ всплеска дельфина `i` на прыжке `hop`. */
const IN_KEYS = Array.from({ length: SEA.dolphins.n }, (_, i) => Array.from({ length: SEA.dolphins.hops + 1 }, (_, h) => "in" + i + ":" + h))

/** Первый раз для ключа сцены — true (и запомнить). */
const once = (s: { flags: Set<string> }, k: string): boolean => (s.flags.has(k) ? false : (s.flags.add(k), true))

/** с — сколько сцена занимает воду. */
const lasts = (kind: Kind): number =>
  kind === "breach" ? SEA.breach.time + 0.5 : kind === "spout" ? SEA.spout.end : SEA.dolphins.hops * SEA.dolphins.time + SEA.dolphins.stagger * SEA.dolphins.n

const LOOK = {
  back: "#1e2a46",
  backGlow: "#0b1222",
  belly: "#7b8fb6",
  dolphin: "#4a6190",
  spray: "#eef6ff",
}

type Drop = { m: Mesh; x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number }
type Rig = { yaw: Node; pitch: Node; roll: Node }
type Scene_ = { kind: Kind; t: number; x: number; z: number; dir: number; done: boolean; flags: Set<string>; near: number }
type Spot = { x: number; z: number; dir: number }

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const range = (r: () => number, [a, b]: number[]): number => lerp(a, b, r())
const clamp01 = (t: number): number => Math.max(0, Math.min(1, t))
const smooth = (t: number): number => t * t * (3 - 2 * clamp01(t))
/** Мягче `smooth`: нулевые скорость и ускорение на концах — движение трогается и встаёт без рывка. */
const smoother = (t: number): number => {
  const x = clamp01(t)
  return x * x * x * (x * (6 * x - 15) + 10)
}
/** Выход с перелётом: доходит до 1, проскакивает на несколько % и возвращается (`c` — сила). */
const backOut = (t: number, c = 1.4): number => {
  const x = clamp01(t) - 1
  return 1 + (c + 1) * x * x * x + c * x * x
}
/** Горб 0 → 1 → 0 на отрезке [0, 1]. */
const bump = (t: number): number => Math.sin(Math.PI * clamp01(t))

/** Кит, прыжок: доля прыжка `u` → нос вверх (°). Держит нос к небу на выходе, плавно перекатывается
 *  через вершину и на входе в воду клюёт чуть глубже, чем ложится. */
const breachNose = (u: number): number => 78 - 114 * smoother((u - 0.05) / 0.78) - 8 * bump((u - 0.78) / 0.22)
/** Кит, прыжок: крен (°, без знака стороны) — заваливается на спину с перелётом и оседает. */
const breachRoll = (u: number): number => 150 * backOut((u - 0.22) / 0.58)
/** Кит, спина и нырок: время сцены → нос вверх (°). */
const spoutNose = (t: number): number => {
  const P = SEA.spout
  if (t < P.surface) return 12 * (1 - smoother(t / P.surface))
  // перед нырком спина горбится — нос чуть вверх, потом голова уходит вниз
  const arch = 7 * bump((t - (P.dive - 0.9)) / 1.2)
  if (t < P.dive) return 2.5 * Math.sin(t * 1.3 + 0.6) * smoother((t - P.surface) / 0.8) + arch
  const k = clamp01((t - P.dive) / (P.end - P.dive))
  return arch - 62 * smoother(k * 1.6)
}
/** Запаздывание звеньев позвоночника кита, с: каждое повторяет наклон головы чуть раньше — тело течёт
 *  по пути головы, а не поворачивается доской. */
const BREACH_LAG = [0.1, 0.2, 0.32]
const SPOUT_LAG = [0.3, 0.6, 0.95]
/** `breachNose` по времени сцены, с — для следа головы в `flex`. */
const breachNoseT = (t: number): number => breachNose(t / SEA.breach.time)
/** Волна гребка по звеньям: амплитуда (°) растёт к хвосту, фаза отстаёт на `step` рад на звено. */
const STROKE = { breach: [5, 11, 20], spout: [2.5, 5, 9], step: 0.9 }

/** Морская жизнь на фоне. Читает `stage`, `phase`, сид (через событие `night`); пишет только `[evt] sea …`.
 *  Подключает `src/boot.ts` после `Gulls`. */
export class SeaLife extends System<"sea-life"> {
  private whale!: Rig
  /** Шарниры кита: позвоночник от головы к лопастям (тангаж, + — звено вверх) и грудные плавники (крен,
   *  + — раскрыт вверх). */
  private wspine: Node[] = []
  /** Скретч своей позы звеньев позвоночника на кадр. */
  private ex = [0, 0, 0]
  private wfins: Node[] = []
  private dolphins: Rig[] = []
  private drops: Drop[] = []
  /** Пенные круги: два — у прыжка кита есть всплеск и широкая волна после. */
  private rings: { m: Mesh; t: number; x: number; z: number; size: number; dur: number }[] = []
  private queue: { at: number; kind: Kind; spots: Spot[]; stage: Stage }[] = []
  private now: Scene_ | null = null
  private t = 0
  /** Где корабли были кадр назад — отсюда их ход (м/с), чтобы предсказать, куда придут за сцену. */
  private prev = new Map<number, { x: number; z: number }>()
  private vel = new Map<number, { vx: number; vz: number }>()
  private seen = new Set<number>()
  private xz: [number, number] = [0, 0]
  /** Разброс брызг — тоже по сиду: та же ночь кадр в кадр. */
  private fx: () => number = rng(1)

  protected onAttach(): void {
    const back = Material.lit({ color: LOOK.back, roughness: 0.6, emissive: LOOK.backGlow })
    const belly = Material.lit({ color: LOOK.belly, roughness: 0.7, emissive: "#1c2440" })
    const dolphin = Material.lit({ color: LOOK.dolphin, roughness: 0.5, emissive: "#121a30" })
    const spray = Material.unlit({ color: LOOK.spray })

    // тело — цепочка: голова с грудью → задняя половина → хвостовой стебель → лопасти, каждое звено на
    // своём шарнире (тангаж). Сферы звеньев перекрываются — на изгибе шва не видно
    const fluke = new Node()
    fluke.name = "whale-fluke-joint"
    fluke.position = [0, 0, -3.0]
    fluke.add(
      ...[-1, 1].map((s) => {
        const blade = Mesh.box({ name: "whale-fluke", position: [1.6 * s, 0, -1.0], scale: [3.4, 0.16, 1.4], material: back, castShadows: false })
        blade.eulerAngles = [0, -22 * s, 0]
        return blade
      }),
    )
    const stalk = new Node()
    stalk.name = "whale-tail-joint"
    stalk.position = [0, 0.05, -4.6]
    stalk.add(Mesh.sphere({ name: "whale-tail", radius: 1, position: [0, 0, -1.2], scale: [0.8, 0.7, 2.4], material: back, castShadows: false }), fluke)
    const rear = new Node()
    rear.name = "whale-rear-joint"
    rear.position = [0, 0.05, -1.5]
    rear.add(
      Mesh.sphere({ name: "whale-rear", radius: 1, position: [0, 0, -1.4], scale: [1.85, 1.7, 4.4], material: back, castShadows: false }),
      Mesh.sphere({ name: "whale-belly", radius: 1, position: [0, -0.55, -1.0], scale: [1.55, 1.2, 3.6], material: belly, castShadows: false }),
      stalk,
    )
    this.wspine = [rear, stalk, fluke]
    this.wfins = [-1, 1].map((s) => {
      const joint = new Node()
      joint.position = [2.0 * s, -0.9, 2.6]
      const fin = Mesh.box({ name: "whale-fin", position: [1.3 * s, 0, 0], scale: [3, 0.18, 1.1], material: back, castShadows: false })
      fin.eulerAngles = [0, 28 * s, 0]
      joint.add(fin)
      joint.eulerAngles = [0, 0, -22 * s]
      return joint
    })
    this.whale = this.rig("whale", [
      Mesh.sphere({ name: "whale-body", radius: 1, position: [0, 0, 1.8], scale: [2.4, 2.2, 5.4], material: back, castShadows: false }),
      Mesh.sphere({ name: "whale-belly", radius: 1, position: [0, -0.75, 2.2], scale: [2.0, 1.5, 4.6], material: belly, castShadows: false }),
      ...this.wfins,
      rear,
    ])

    for (let i = 0; i < SEA.dolphins.n; i++) {
      const fin = Mesh.box({ name: "dolphin-fin", position: [0, 0.55, -0.1], scale: [0.08, 0.7, 0.6], material: dolphin, castShadows: false })
      fin.eulerAngles = [-30, 0, 0]
      const tail = Mesh.box({ name: "dolphin-tail", position: [0, 0, -2.1], scale: [1.3, 0.08, 0.45], material: dolphin, castShadows: false })
      this.dolphins.push(this.rig("dolphin-" + i, [
        Mesh.sphere({ name: "dolphin-body", radius: 1, scale: [0.5, 0.55, 2.1], material: dolphin, castShadows: false }),
        fin,
        tail,
      ]))
    }

    for (let i = 0; i < SEA.drops; i++) {
      const m = Mesh.sphere({ name: "sea-spray", radius: 1, material: spray, castShadows: false })
      m.visible = false
      this.scene.add(m)
      this.drops.push({ m, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 1 })
    }
    const foamMat = Material.unlit({ color: "#ffffffff", map: foamTexture(0.22), transparent: true })
    for (let i = 0; i < 2; i++) {
      const m = Mesh.plane({ name: "sea-foam", normal: [0, 1, 0], scale: 1, material: foamMat, castShadows: false })
      m.visible = false
      this.scene.add(m)
      this.rings.push({ m, t: -1, x: 0, z: 0, size: 1, dur: 2.6 })
    }

    this.reset(1)
    bus.on("night", (s) => this.reset(s))
  }

  /** Узел с поворотами по отдельности: рыскание → тангаж → крен, без сюрпризов порядка углов. */
  private rig(name: string, parts: Node[]): Rig {
    const yaw = new Node()
    yaw.name = name
    const pitch = new Node()
    const roll = new Node()
    roll.add(...parts)
    pitch.add(roll)
    yaw.add(pitch)
    yaw.visible = false
    this.scene.add(yaw)
    return { yaw, pitch, roll }
  }

  /** Новая ночь: расписание сцен по сиду; всё спрятать. */
  private reset(seed: number): void {
    const r = rng(seed * 48271 + 3)
    const alt = rng(seed * 69621 + 11)
    // сцены — по бокам залива и движутся наружу: середину держат корабли и луч. Мест несколько: какое
    // свободно от кораблей — решается в момент старта (`pick`)
    this.queue = SEA.plan.map((p) => {
      const at = range(r, p.at)
      const kind = p.kinds[Math.floor(r() * p.kinds.length) % p.kinds.length]
      const side = r() < 0.5 ? -1 : 1
      const spots: Spot[] = [{ x: range(r, p.x) * side, z: range(r, p.z), dir: side }]
      for (let i = 1; i < SEA.tries; i++) {
        // поровну на обе стороны, начиная с противоположной
        const s = i % 2 ? -side : side
        spots.push({ x: range(alt, p.x) * s, z: range(alt, p.z), dir: s })
      }
      return { at, kind, spots, stage: p.stage }
    })
    // две сцены в дождь — разные
    if (this.queue.length >= 3 && this.queue[1].kind === this.queue[2].kind) this.queue[2].kind = this.queue[1].kind === "spout" ? "dolphins" : "spout"
    this.fx = rng(seed * 16807 + 29)
    this.now = null
    this.t = 0
    this.prev.clear()
    this.vel.clear()
    this.hideAll()
  }

  /** Ход кораблей за кадр: по нему `pick` предсказывает, где они будут во время сцены. */
  private trackBoats(dt: number): void {
    // без объектов на кадр: записи `prev`/`vel` правятся на месте, новые — только у нового корабля
    const seen = this.seen
    seen.clear()
    for (const b of boatsNow) {
      seen.add(b.id)
      const p = this.prev.get(b.id)
      if (p) {
        const vx = (b.x - p.x) / dt
        const vz = (b.z - p.z) / dt
        const v = this.vel.get(b.id)
        if (v) {
          v.vx = vx
          v.vz = vz
        } else this.vel.set(b.id, { vx, vz })
        p.x = b.x
        p.z = b.z
      } else this.prev.set(b.id, { x: b.x, z: b.z })
    }
    // удаление текущей записи во время обхода Map — по спецификации безопасно
    for (const id of this.prev.keys()) if (!seen.has(id)) (this.prev.delete(id), this.vel.delete(id))
  }

  /** Насколько близко (м) к кораблю, скале или воротам подойдёт зверь на этом месте за всю сцену. */
  private clearance(kind: Kind, s: Spot): number {
    const T = lasts(kind)
    let near = Infinity
    for (let t = 0; t <= T + 1e-6; t += 0.5) {
      const [x, z] = pathAt(kind, s.x, s.z, s.dir, t)
      for (const b of boatsNow) {
        const v = this.vel.get(b.id) ?? { vx: 0, vz: 0 }
        near = Math.min(near, Math.hypot(x - (b.x + v.vx * t), z - (b.z + v.vz * t)))
      }
      // скала и ворота стоят на месте — им хватает меньшего зазора, чем идущему кораблю
      for (const k of rocks) near = Math.min(near, Math.hypot(x - k.x, z - k.z) - k.r + SEA.still)
      near = Math.min(near, Math.hypot(x - GATE.x, z - GATE.z) - GATE_RADIUS + SEA.still)
    }
    return near
  }

  /** Первое по сиду место, где зверь не подходит к кораблям ближе `SEA.clear`; нет такого — самое
   *  свободное. Корабли и сид те же → то же место: ночь кадр в кадр. */
  private pick(kind: Kind, spots: Spot[]): { spot: Spot; clear: number } {
    let best = { spot: spots[0], clear: -Infinity }
    for (const spot of spots) {
      const clear = this.clearance(kind, spot)
      if (clear >= SEA.clear[kind]) return { spot, clear }
      if (clear > best.clear) best = { spot, clear }
    }
    return best
  }

  /** Самое близкое за сцену расстояние от зверя до корабля — в лог в конце сцены (`near=`). */
  private nearest(s: Scene_): void {
    if (s.t > lasts(s.kind)) return
    const p = pathAt(s.kind, s.x, s.z, s.dir, s.t, this.xz)
    const x = p[0]
    const z = p[1]
    for (const b of boatsNow) s.near = Math.min(s.near, Math.hypot(x - b.x, z - b.z))
  }

  private hideAll(): void {
    this.whale.yaw.visible = false
    for (const d of this.dolphins) d.yaw.visible = false
    for (const d of this.drops) (d.life = 0), (d.m.visible = false)
    for (const r of this.rings) (r.t = -1), (r.m.visible = false)
  }

  /** Поставить узел: точка, курс (°), нос вверх (°), крен (°). */
  private pose(r: Rig, x: number, y: number, z: number, yaw: number, noseUp: number, roll: number): void {
    r.yaw.position = v3(x, y, z)
    r.yaw.eulerAngles = v3(0, yaw, 0)
    r.pitch.eulerAngles = v3(-noseUp, 0, 0)
    r.roll.eulerAngles = v3(0, 0, roll)
  }

  /** Брызги: `n` капель из точки; `up` — скорость вверх, `out` — вбок, `size` — радиус капли, м. */
  private splash(x: number, y: number, z: number, n: number, up: number[], out: number, size: number[], life: number[]): void {
    let made = 0
    for (const d of this.drops) {
      if (made >= n) break
      if (d.life > 0) continue
      const a = this.fx() * Math.PI * 2
      const o = out * (0.4 + 0.6 * this.fx())
      d.x = x
      d.y = y
      d.z = z
      d.vx = Math.cos(a) * o
      d.vz = Math.sin(a) * o
      d.vy = lerp(up[0], up[1], this.fx())
      d.size = lerp(size[0], size[1], this.fx())
      d.max = lerp(life[0], life[1], this.fx())
      d.life = d.max
      d.m.visible = true
      made++
    }
  }

  /** Пенный круг: свободный, иначе самый старый. `dur` — сколько расходится, с. */
  private foam(x: number, z: number, size: number, dur = 2.6): void {
    let r = this.rings[0]
    for (const c of this.rings) {
      if (c.t < 0) {
        r = c
        break
      }
      if (c.t > r.t) r = c
    }
    r.x = x
    r.z = z
    r.size = size
    r.dur = dur
    r.t = 0
    r.m.visible = true
  }

  /** Позвоночник и плавники кита, градусы. Звено `i` = след головы (`nose` с запаздыванием `lag[i]`
   *  относительно звена перед ним, доля `follow`) + волна гребка (`stroke`, частота `w` рад/с) + своя
   *  поза (`extra[i]`). Всё — функции времени сцены: та же ночь — тот же кадр. */
  private flex(t: number, nose: (t: number) => number, lag: number[], follow: number, stroke: number, amp: number[], w: number, extra: number[], fin: number): void {
    let ahead = nose(t)
    for (let i = 0; i < this.wspine.length; i++) {
      const back = nose(t - lag[i])
      const wave = stroke * amp[i] * Math.sin(t * w - i * STROKE.step)
      this.wspine[i].eulerAngles = v3(follow * (ahead - back) + wave + extra[i], 0, 0)
      ahead = back
    }
    this.wfins[0].eulerAngles = v3(0, 0, 22 - fin)
    this.wfins[1].eulerAngles = v3(0, 0, fin - 22)
  }

  update(): void {
    if (phase.value === "paused") return
    const dt = clock.dt
    if (dt <= 0) return
    if (phase.value === "night") {
      this.t += dt
      this.trackBoats(dt)
      const next = this.queue[0]
      if (!this.now && next && this.t >= next.at) {
        this.queue.shift()
        // этап уже другой (ускорение, ранний рассвет) — сцену пропускаем
        if (stage.value === next.stage) {
          const { spot, clear } = this.pick(next.kind, next.spots)
          this.now = { kind: next.kind, t: 0, x: spot.x, z: spot.z, dir: spot.dir, done: false, flags: new Set(), near: Infinity }
          evt("sea", next.kind, "x=" + Math.round(spot.x), "z=" + Math.round(spot.z), "clear=" + Math.round(Math.min(clear, 99)))
        }
      }
    } else if (this.now) {
      // проезд рассвета или старт заново — сцену убрать
      this.now = null
      this.hideAll()
    }

    const s = this.now
    if (s) {
      s.t += dt
      if (s.kind === "breach") this.breach(s)
      else if (s.kind === "spout") this.spout(s)
      else this.leap(s)
      this.nearest(s)
      if (s.done) {
        evt("sea", "end", s.kind, "near=" + Math.round(Math.min(s.near, 99)))
        this.now = null
        this.whale.yaw.visible = false
        for (const d of this.dolphins) d.yaw.visible = false
      }
    }
    this.tickDrops(dt)
  }

  /** Кит выпрыгивает: хвост бьёт и выталкивает его носом вверх, вода стекает простынёй; на вершине кит
   *  раскидывает плавники и заваливается на спину; падает плашмя — столб воды, юбка брызг, шлепок хвоста. */
  private breach(s: Scene_): void {
    const B = SEA.breach
    const u = s.t / B.time
    const yaw = s.dir > 0 ? 70 : -70
    const fx = Math.sin((yaw * Math.PI) / 180)
    const fz = Math.cos((yaw * Math.PI) / 180)
    if (u <= 1) {
      // выход — быстрый, вершина — зависание, падение — с ускорением; вперёд — разгон и торможение водой
      const y = -9 + (B.height + 9) * Math.sin(Math.PI * u) - 4 * u
      const fwd = B.drift * (0.75 * u + 0.25 * smooth(u))
      const wx = s.x + fx * fwd
      const wz = s.z + fz * fwd
      const nose = breachNose(u)
      const roll = breachRoll(u) * s.dir
      // пока толкается — волна гребка от головы к хвосту; в воздухе хвост подгибается, на входе хлещет по
      // воде (вершина хлыста — шлепок `slap`, u ≈ 0.86); плавники раскрываются с перелётом, перед ударом прижаты
      const push = 1 - smoother((u - 0.12) / 0.24)
      const air = bump((u - 0.3) / 0.55)
      const whip = bump((u - 0.78) / 0.16)
      const ex = this.ex
      ex[0] = 4 * air + 6 * whip
      ex[1] = 8 * air + 12 * whip
      ex[2] = 12 * air + 24 * whip - 10 * bump((u - 0.9) / 0.1)
      const fin = 12 * Math.sin(s.t * 8 - 0.6) * push + 42 * backOut((u - 0.27) / 0.24, 2) - 36 * backOut((u - 0.66) / 0.12, 1.2)
      this.whale.yaw.visible = true
      this.pose(this.whale, wx, y, wz, yaw, nose, roll)
      this.flex(s.t, breachNoseT, BREACH_LAG, 1, push, STROKE.breach, 10, ex, fin)
      if (u > 0.05 && once(s, "out")) {
        this.splash(wx, 0.2, wz, 18, [6, 12], 3, [0.4, 0.8], [0.9, 1.5])
        this.foam(wx, wz, 6)
      }
      // водяная простыня: пока тело выходит из воды, у кромки рвутся струи
      for (let i = 0; i < SHEET.length; i++) {
        if (u > SHEET[i] && once(s, SHEET_KEYS[i])) this.splash(wx, 0.3, wz, 8, [5, 10], 2.4, [0.3, 0.6], [0.7, 1.2])
      }
      // с тела в воздухе стекает вода
      for (let i = 0; i < STREAM.length; i++) {
        if (u > STREAM[i] && once(s, STREAM_KEYS[i])) this.splash(wx, Math.max(1, y), wz, 6, [-1, 2], 2.6, [0.22, 0.42], [0.8, 1.3])
      }
      if (u > 0.77 && once(s, "in")) {
        // столб вверх, широкая юбка в стороны, две волны пены
        this.splash(wx, 0.4, wz, 36, [10, 18], 3.5, [0.5, 1.1], [1.3, 2.1])
        this.splash(wx, 0.3, wz, 30, [3, 7], 10, [0.4, 0.8], [0.9, 1.5])
        this.foam(wx, wz, 11)
        evt("sea", "splash")
      }
      if (u > 0.86 && once(s, "slap")) {
        // шлепок хвоста позади тела
        const tx = wx - fx * 9, tz = wz - fz * 9
        this.splash(tx, 0.3, tz, 16, [6, 11], 4, [0.35, 0.75], [0.9, 1.5])
        this.foam(wx - fx * 4, wz - fz * 4, 17, 3.6)
      }
    } else {
      this.whale.yaw.visible = false
      if (s.t > B.time + 1.5) s.done = true
    }
  }

  /** Кит всплывает спиной, дважды пускает фонтан и ныряет — хвост встаёт из воды и уходит. */
  private spout(s: Scene_): void {
    const P = SEA.spout
    const t = s.t
    const yaw = s.dir > 0 ? 80 : -80
    const fx = Math.sin((yaw * Math.PI) / 180)
    const fz = Math.cos((yaw * Math.PI) / 180)
    const fwd = 1.1 * t
    const x = s.x + fx * fwd
    const z = s.z + fz * fwd
    let y: number
    const nose = spoutNose(t)
    // всплывает с замедлением и чуть проскакивает, на спине покачивается, нырок — с разгоном вниз
    if (t < P.surface) y = lerp(-3.4, -1.5, backOut(t / P.surface, 1.2))
    else if (t < P.dive) y = -1.5 + 0.15 * Math.sin(t * 1.3) * smoother((t - P.surface) / 0.8)
    else {
      const k = clamp01((t - P.dive) / (P.end - P.dive))
      y = -1.5 - 9 * k * k
    }
    this.whale.yaw.visible = true
    this.pose(this.whale, x, y, z, yaw, nose, 1.5 * Math.sin(t * 0.9))
    // плывёт — волна гребка мерно бежит к хвосту; ныряя, кит выгибается и поднимает лопасти из воды —
    // стебель следом за спиной, лопасти последними
    const dive = t < P.dive ? 0 : smoother(((t - P.dive) / (P.end - P.dive)) * 1.8)
    const ex = this.ex
    ex[0] = 6 * dive
    ex[1] = 14 * dive * smoother(((t - P.dive) / (P.end - P.dive)) * 1.8 - 0.1)
    ex[2] = 26 * dive * smoother(((t - P.dive) / (P.end - P.dive)) * 1.8 - 0.25)
    this.flex(t, spoutNose, SPOUT_LAG, 0.6, 1 - dive, STROKE.spout, 1.8, ex, 8 * Math.sin(t * 1.4 + 1) - 14 * dive)
    // с поднятых лопастей стекает вода
    for (let i = 0; i < DRIP.length; i++) {
      if (t > P.dive + DRIP[i] && once(s, DRIP_KEYS[i])) {
        const up = (-nose * Math.PI) / 180
        const tx = x - fx * 9 * Math.cos(up), tz = z - fz * 9 * Math.cos(up)
        this.splash(tx, Math.max(0.5, y + 9 * Math.sin(up)), tz, 10, [0, 2.5], 1.4, [0.2, 0.4], [0.7, 1.1])
      }
    }
    // фонтан из дыхала: высокий столб мелкой мороси
    for (let i = 0; i < P.blow.length; i++) {
      if (t > P.blow[i] && once(s, BLOW_KEYS[i])) {
        const bx = x + fx * 3, bz = z + fz * 3
        this.splash(bx, 0.8, bz, 16, [9, 14], 1.1, [0.25, 0.55], [1.2, 1.9])
        evt("sea", "blow")
      }
    }
    if (t > P.dive + 0.4 && once(s, "dive")) this.foam(x, z, 6)
    if (t > P.end) s.done = true
  }

  /** Стайка дельфинов: каждый прыгает дугами, с брызгами на входе. */
  private leap(s: Scene_): void {
    const D = SEA.dolphins
    const yaw = s.dir > 0 ? 90 : -90
    const fx = s.dir
    let alive = false
    for (let i = 0; i < this.dolphins.length; i++) {
      const d = this.dolphins[i]
      const local = s.t - i * D.stagger
      const total = D.hops * D.time
      if (local < 0 || local > total) {
        d.yaw.visible = false
        if (local <= total) alive = true
        continue
      }
      alive = true
      const hop = Math.floor(local / D.time)
      const u = (local - hop * D.time) / D.time
      const along = (hop + u) * D.len
      // дуга чуть глубже воды на концах — входит и выходит из-под поверхности
      const y = -0.8 + (D.height + 0.8) * Math.sin(Math.PI * u)
      const lane = (i - (D.n - 1) / 2) * 1.6
      d.yaw.visible = true
      this.pose(d, s.x + fx * along, y, s.z + lane, yaw, 48 * Math.cos(Math.PI * u), 0)
      if (u > 0.9 && once(s, IN_KEYS[i]?.[hop] ?? "in" + i + ":" + hop)) {
        this.splash(s.x + fx * (along + 0.5), 0.1, s.z + lane, 4, [2, 4], 1.2, [0.18, 0.32], [0.5, 0.8])
      }
    }
    if (!alive && s.t > 1) s.done = true
  }

  private tickDrops(dt: number): void {
    for (const d of this.drops) {
      if (d.life <= 0) continue
      d.life -= dt
      if (d.life <= 0) {
        d.m.visible = false
        continue
      }
      d.vy -= SEA.gravity * dt
      d.x += d.vx * dt
      d.y += d.vy * dt
      d.z += d.vz * dt
      if (d.y < -0.2) {
        d.life = 0
        d.m.visible = false
        continue
      }
      const k = d.size * Math.min(1, (d.life / d.max) * 1.6)
      d.m.position = v3(d.x, d.y, d.z)
      d.m.scale = k
    }
    for (const c of this.rings) {
      if (c.t < 0) continue
      c.t += dt
      const k = c.t / c.dur
      if (k >= 1) {
        c.m.visible = false
        c.t = -1
      } else {
        // пена расходится и тонет: под водой её прячет сама вода
        const r = c.size * (0.5 + 0.9 * smooth(k))
        c.m.position = v3(c.x, 0.12 - 0.5 * k * k, c.z)
        c.m.scale = r * 2
      }
    }
  }
}
