// Тропа-коридор: наружу — геометрия тропы (`path.ts`), здесь — system `Trail`: куски мира вокруг героя.
// Контракт для героя и камеры (не менять): trailPoint, trailDirection, groundHeight, TRAIL_WIDTH.
// Координаты — сцены (с плавающим центром мира, см. `path.ts`): брать каждый кадр заново, а кто
// хранит их между кадрами — подписаться на `onOriginShift`.
import { evt } from "../core/events"
import { distance, seed } from "../core/state"
import { biomeAt } from "./biome"
import { buildChunk, CHUNK, type Chunk } from "./chunk"
import { maybeRebase, pathFor, progressAt, SEA_LEVEL } from "./path"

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

/** Визуал тропы: куски впереди строятся (по одному за кадр, ближние первыми), позади — уничтожаются. */
export class Trail extends System<"trail"> {
  private chunks = new Map<number, Chunk>()
  private sea!: Mesh
  private seed = Number.NaN
  private complete = false

  onAttach(): void {
    const b = biomeAt(0)
    this.sea = Mesh.from(Geometry.plane(), {
      name: "sea",
      material: Material.lit({ color: b.water, roughness: 0.18 }),
      scale: [900, 1, 900],
      receiveShadows: true,
    })
    this.scene.add(this.sea)
    evt("trail", "check", `seed=${CHECK_SEED}`, `1km=${fingerprint(CHECK_SEED, 1000)}`, `300km=${fingerprint(CHECK_SEED, 300000)}`)
    this.stream(8)
  }

  onDetach(): void {
    this.clear()
    this.sea.destroy()
  }

  private clear(): void {
    for (const c of this.chunks.values()) c.destroy()
    this.chunks.clear()
  }

  update(): void {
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
    this.sea.position = [cam.x, SEA_LEVEL + 0.09 * Math.sin(tt * 0.9) + 0.04 * Math.sin(tt * 2.3 + 1), cam.z]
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
    for (const [i, c] of this.chunks) {
      if (keep.has(i)) continue
      c.destroy()
      this.chunks.delete(i)
    }
    // ни одного куска рядом (старт, прыжок дистанции) — строим больше за раз, чтобы не было пустоты
    if (!this.chunks.has(want[0])) budget = Math.max(budget, 3)
    const path = pathFor(this.seed)
    for (const i of want) {
      if (budget <= 0) break
      if (this.chunks.has(i)) continue
      const c = buildChunk(path, i)
      this.scene.add(c.node)
      this.chunks.set(i, c)
      budget--
    }
    // все нужные куски на месте — строка для тестов (после старта, прыжка, каждого нового куска)
    const complete = want.every((i) => this.chunks.has(i))
    if (complete && !this.complete) evt("trail", "ready", `d=${Math.round(distance.value)}`, `chunks=${this.chunks.size}`)
    this.complete = complete
  }

  /** Сколько кусков сейчас в сцене (для отладки и тестов). */
  get chunkCount(): number { return this.chunks.size }
}
