// Тропа-коридор: наружу — геометрия тропы (`path.ts`), здесь — system `Trail`: куски мира вокруг героя.
// Контракт для героя и камеры (не менять): trailPoint, trailDirection, groundHeight, TRAIL_WIDTH.
// Координаты — сцены (с плавающим центром мира, см. `path.ts`): брать каждый кадр заново, а кто
// хранит их между кадрами — подписаться на `onOriginShift`.
import { evt } from "../core/events"
import { distance, mode, seed } from "../core/state"
import { type BiomeId, blendAt, BLEND, mixColor, nextBoundary, weightOf } from "./biome"
import { buildChunk, CHUNK, type Chunk, clockMs, scatter } from "./chunk"
import { FLORA } from "./flora"
import { maybeRebase, pathFor, progressAt, SEA_LEVEL, trailPoint } from "./path"

export {
  groundHeight, onOriginShift, progressAt, SEA_LEVEL, TRAIL_WIDTH, trailDirection, trailOffset, trailPoint,
} from "./path"

/** Сколько метров мира держать позади и впереди героя (по продвижению s). */
const BEHIND = 70
const AHEAD = 170

/** Сид и точки для проверки детерминизма (`tests/trail.flow.json`): тот же сид — те же числа. */
const CHECK_SEED = 12345

/** Отпечаток тропы сида: истинные координаты точки на пути `d` (x, высота, s). */
const fingerprint = (s: number, d: number): string => {
  const p = pathFor(s)
  const at = p.progressAt(d)
  const x = p.centerX(at)
  return `${x.toFixed(2)},${p.height(x, at).toFixed(2)},${at.toFixed(2)}`
}

/** Растительность биома `id` сида на первых `chunks` кусках (у пляжа — как есть; у остальных — как
 *  будто биом везде): сколько каждого вида и сколько крупного в коридоре камеры (−12 < u < 5,5 —
 *  «море» сбоку, тропа, место костра; см. `flora.ts`). Коридор должен быть 0. */
const floraCheck = (s: number, chunks: number, id: BiomeId): string => {
  const p = pathFor(s)
  const kinds = FLORA[id].kinds
  const counts = kinds.map(() => 0)
  let corridor = 0
  for (let i = 0; i < chunks; i++) {
    kinds.forEach((kind, k) => {
      for (const f of scatter(p, i, id, k, id === "beach")) {
        counts[k]++
        if (kind.big?.(f.sc) && f.u > -12 && f.u < 5.5) corridor++
      }
    })
  }
  return kinds.map((k, i) => `${k.name}=${counts[i]}`).join(" ") + ` corridor=${corridor}`
}

/** Отладочный прыжок (только тесты и проверка кадра, на телефоне клавиш нет): F7 до старта или на
 *  ходу — герой переносится за STITCH_LEAD м до следующего стыка биомов (повтор — к следующему). */
const JUMP_KEY = "F7"
const STITCH_LEAD = 150

/** Замер сборки кусков (#45): строка `[evt] chunk build …` на каждый построенный кусок (формат —
 *  `src/scene/README.md`). F8 включает и выключает (desktop, сценарий: `{ "key": "F8", "ms": 16 }`);
 *  на телефоне клавиш нет — PERF_AT_START = true и `lecodes dev` (логи телефона идут в терминал).
 *  Вместе с замером включается `device.statsOverlay` (строка fps хоста). */
const PERF_KEY = "F8"
const PERF_AT_START = false

/** Миллисекунды с одним знаком. */
const ms1 = (v: number): string => v.toFixed(1)

/** Визуал тропы: куски впереди строятся (по одному за кадр, ближние первыми), позади — уничтожаются. */
export class Trail extends System<"trail"> {
  private chunks = new Map<number, Chunk>()
  private sea!: Mesh
  private seed = Number.NaN
  private complete = false
  private cleared = 0
  private perf = false

  private unkey?: () => void
  private seaKey = ""
  private readonly water = Material.lit({ color: "#4cbcc6", roughness: 0.18 })
  private readonly land = Material.lit({ color: "#9ccb58", roughness: 0.95 })

  onAttach(): void {
    this.sea = Mesh.from(Geometry.plane({ normal: [0, 1, 0] }), {
      name: "sea",
      material: this.water,
      scale: [900, 1, 900],
      // тени на воде читаются как грязь, а на огромной плоскости ещё и рябят точками (shadow acne)
      receiveShadows: false,
      castShadows: false,
    })
    this.scene.add(this.sea)
    evt("trail", "check", `seed=${CHECK_SEED}`, `1km=${fingerprint(CHECK_SEED, 1000)}`, `300km=${fingerprint(CHECK_SEED, 300000)}`)
    evt("flora", "check", `seed=${CHECK_SEED}`, floraCheck(CHECK_SEED, 32, "beach"))
    for (const id of ["jungle", "meadow"] as const) evt("flora", "check", id, `seed=${CHECK_SEED}`, floraCheck(CHECK_SEED, 32, id))
    const firstStitch = nextBoundary(CHECK_SEED, 0)
    evt("biome", "check", `seed=${CHECK_SEED}`, `first=${Math.round(firstStitch)}`, `next=${Math.round(nextBoundary(CHECK_SEED, firstStitch + 1))}`)
    const onKey = (e: { code: string }): void => {
      if (e.code === JUMP_KEY) this.jump()
      if (e.code === PERF_KEY) this.setPerf(!this.perf)
    }
    Input.on("keydown", onKey)
    this.unkey = () => Input.off("keydown", onKey)
    if (PERF_AT_START) this.setPerf(true)
    this.stream(8)
  }

  onDetach(): void {
    this.unkey?.()
    this.clear()
    this.sea.destroy()
  }

  /** Отладка: к следующему стыку биомов (см. JUMP_KEY). Не на привале и не на финише. */
  private jump(): void {
    if (mode.value !== "start" && mode.value !== "walk") return
    const s = progressAt(distance.value)
    const target = nextBoundary(this.seed, s + BLEND / 2 + STITCH_LEAD + 1) - BLEND / 2 - STITCH_LEAD
    // путь d растёт чуть быстрее продвижения s: подобрать d, при котором s = target
    let d = distance.value + (target - s)
    for (let i = 0; i < 4; i++) d += target - progressAt(d)
    distance.value = Math.max(distance.value, d)
    evt("debug", "jump", `d=${Math.round(distance.value)}`)
  }

  /** Отладка: замер сборки кусков (см. PERF_KEY). */
  private setPerf(on: boolean): void {
    this.perf = on
    device.statsOverlay = on
    evt("debug", "perf", on ? "on" : "off")
  }

  private clear(): void {
    for (const c of this.chunks.values()) c.destroy()
    this.chunks.clear()
  }

  update(dt: number): void {
    // центр мира — к герою, если ушёл далеко (до героя и камеры: они в этом же кадре уже в новых координатах)
    if (maybeRebase()) {
      for (const c of this.chunks.values()) c.place()
      evt("trail", "origin", `d=${Math.round(distance.value)}`)
    }
    this.stream(1)
    // море — бесконечная плоскость под камерой; прибой — вода дышит, и полоса мокрого песка то
    // открывается, то уходит под воду
    const cam = this.scene.camera.worldPosition
    const tt = Time.unscaledNow
    const beach = this.seaReach()
    const surf = 0.09 * Math.sin(tt * 0.9) + 0.04 * Math.sin(tt * 2.3 + 1)
    this.sea.position = [cam.x, SEA_LEVEL + surf * beach, cam.z]
    this.clearView(cam, Math.min(dt, 0.25))
  }

  /** Сколько моря в загруженном мире (0…1): максимум веса пляжа позади и впереди. Вне пляжа плоскость
   *  моря остаётся под землёй и за краем кусков — там она «дальняя земля» цвета биома, а не вода. */
  private seaReach(): number {
    const s = progressAt(distance.value)
    const S = this.seed
    const w = Math.max(weightOf(blendAt(S, s - BEHIND), "beach"), weightOf(blendAt(S, s), "beach"), weightOf(blendAt(S, s + AHEAD), "beach"))
    // в загруженных кусках вода видна, пока вес пляжа выше ~0,3 (рельеф опускается под уровень моря)
    const k = Math.round(Math.min(1, Math.max(0, (w - 0.1) / 0.3)) * 16) / 16
    const here = blendAt(S, s)
    const key = `${here.a.name}/${here.b.name}/${Math.round(here.t * 16)}/${k}`
    if (key !== this.seaKey) {
      this.seaKey = key
      const far = mixColor(here.a.ground.sand, here.b.ground.sand, here.t)
      const water = mixColor(here.a.water, here.b.water, here.t)
      // вода блестит, дальняя земля — матовая; материал меняется, когда воды в кадре уже почти нет
      const mat = k >= 0.5 ? this.water : this.land
      mat.color = mixColor(far, water, k)
      if (this.sea.material !== mat) this.sea.material = mat
    }
    return k
  }

  /** Что всё же оказалось у объектива или между камерой и героем — плавно убрать (`Chunk.clearView`).
   *  Герой — по точке тропы на его дистанции (на привале он в паре метров сбоку — коридор шире). */
  private clearView(cam: Vec3, dt: number): void {
    const hero = trailPoint(distance.value)
    const look = new Vec3(hero.x, hero.y + 0.9, hero.z)
    let n = 0
    for (const c of this.chunks.values()) n += c.clearView(cam, look, dt)
    if (n !== this.cleared) evt("flora", `clear n=${n}`)
    this.cleared = n
  }

  /** Номера кусков, которые должны быть, ближние к герою — первыми. */
  private wanted(): number[] {
    const s = progressAt(distance.value)
    const first = Math.floor((s - BEHIND) / CHUNK)
    const last = Math.floor((s + AHEAD) / CHUNK)
    const here = Math.floor(s / CHUNK)
    const list: number[] = []
    for (let i = first; i <= last; i++) list.push(i)
    return list.sort((a, b) => Math.abs(a - here) - Math.abs(b - here))
  }

  /** Убрать лишние куски, достроить до `budget` недостающих. */
  private stream(budget: number): void {
    if (seed.value !== this.seed) {
      // новый сид — другой мир: всё старое прочь
      this.seed = seed.value
      this.clear()
      evt("trail", `seed=${this.seed}`, `d=${Math.round(distance.value)}`)
    }
    const want = this.wanted()
    const keep = new Set(want)
    const t0 = clockMs()
    const gone: number[] = []
    for (const [i, c] of this.chunks) {
      if (keep.has(i)) continue
      c.destroy()
      this.chunks.delete(i)
      gone.push(i)
    }
    const destroy = clockMs() - t0
    // ни одного куска рядом (старт, прыжок дистанции) — строим больше за раз, чтобы не было пустоты
    if (!this.chunks.has(want[0])) budget = Math.max(budget, 3)
    const path = pathFor(this.seed)
    let built = 0
    for (const i of want) {
      if (budget <= 0) break
      if (this.chunks.has(i)) continue
      const c = buildChunk(path, i)
      const ta = clockMs()
      this.scene.add(c.node)
      const add = clockMs() - ta
      this.chunks.set(i, c)
      budget--
      // уничтожение старых — в строке первого куска этого кадра (дальше в том же кадре — 0)
      if (this.perf) this.logBuild(c, add, built === 0 ? destroy : 0, built === 0 ? gone.length : 0)
      built++
    }
    if (this.perf && gone.length && built === 0) evt("chunk", "drop", `i=${gone.join(",")}`, `ms=${ms1(destroy)}`, `frame=${Time.frame}`)
    // все нужные куски на месте — строка для тестов (после старта, прыжка, каждого нового куска)
    const complete = want.every((i) => this.chunks.has(i))
    if (complete && !this.complete) evt("trail", "ready", `d=${Math.round(distance.value)}`, `chunks=${this.chunks.size}`)
    this.complete = complete
  }

  /** Строка замера на построенный кусок (формат — `src/scene/README.md`). */
  private logBuild(c: Chunk, add: number, destroy: number, gone: number): void {
    const s = c.stats
    evt(
      "chunk", "build", `i=${c.index}`, `ms=${ms1(s.ms + add)}`,
      `ground=${ms1(s.ground)}`, `tex=${ms1(s.tex)}`, `skin=${ms1(s.skin)}`, `mesh=${ms1(s.mesh)}`,
      `flora=${ms1(s.flora)}`, `meshes=${s.meshes}`, `inst=${s.inst}`, `add=${ms1(add)}`,
      `destroy=${ms1(destroy)}`, `gone=${gone}`, `blend=${s.blend ? 1 : 0}`, `first=${s.first.join(",") || "-"}`,
      `frame=${Time.frame}`,
    )
  }

  /** Сколько кусков сейчас в сцене (для отладки и тестов). */
  get chunkCount(): number { return this.chunks.size }
}
