// Залив по сиду: скалы (видны только в луче или при молнии, вокруг пена; вне луча — в тумане) и
// гавань — вход между молами (`HARBOR`) с огнями на молах и причале. Корабли спрашивают у залива, где
// скалы и ворота (`scene/ships.ts` → `rocks`, `GATE`, `inGate`). Всё — примитивы.
import { BAY, HARBOR, ROCKS, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { flash, lamp, seed, spot, weather } from "../core/state"

/** Детерминированный ГПСЧ (mulberry32): тот же сид → те же числа. Берут скалы и корабли. */
export const rng = (s: number): (() => number) => {
  let a = s >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Скала ночи: центр на воде, радиус (м) и имя — для записок капитанов (`nearMiss`). */
export type Rock = { name: string; x: number; z: number; r: number }

/** Скалы текущей ночи (пересобираются на событие `night`). Читает `scene/ships.ts`. */
export const rocks: Rock[] = []

/** с — сколько ещё скала i показана без луча (о неё разбился корабль; ставит `ships.ts` через `revealRock`). */
const revealLeft: number[] = []

/** Показать скалу `i` на `sec` с без луча — корабль разбился о неё, должно быть видно обо что. */
export const revealRock = (i: number, sec: number): void => {
  revealLeft[i] = Math.max(revealLeft[i] ?? 0, sec)
}

/** Ворота гавани — середина входа между молами. */
export const GATE = { x: HARBOR.x, z: HARBOR.z }

/** м — корабль ближе этого к воротам прошёл в гавань. */
export const GATE_RADIUS = HARBOR.width * 0.6

/** Прошёл ли корабль ворота гавани. */
export const inGate = (x: number, z: number): boolean => Math.hypot(x - GATE.x, z - GATE.z) < GATE_RADIUS

const ROCK_NAMES = [
  "Чёрный Зуб", "Три Сестры", "Старый Кит", "Вдовий Камень", "Ворчун", "Лысая Луда", "Бараний Лоб",
  "Совиный Камень", "Кривой Палец", "Серая Шапка", "Медвежья Спина", "Сонный Тюлень",
]

/** Цвета: скала в тени (почти как вода — тонет в тумане) → в луче; пена; молы и огни гавани. */
const LOOK = {
  rockDark: [52, 86, 134],
  rockLit: [196, 202, 214],
  /** Собственное свечение проявленной скалы — чтобы читалась и при слабом лунном свете. */
  rockGlow: "#4c5468",
  foam: [235, 244, 255],
  mole: "#56607a",
  quay: "#46506a",
  lampWarm: "#ffd27a",
  lampGreen: "#7dffb0",
  lampRed: "#ff8a7a",
}

/** 1/с — как быстро скала проступает в луче и тает вне его. */
const REVEAL_RATE = 8

/** Кольцо пены: прозрачный центр, яркое кольцо, мягкий край. Берёт и `ships.ts` (всплеск крушения). */
export const foamTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      const ring = Math.max(0, 1 - Math.abs(r - 0.62) / 0.3)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 255
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(ring, 1.4))
    }
  return Texture.fromPixels(N, N, px)
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")
const mix = (a: number[], b: number[], k: number): string =>
  "#" + hex2(a[0] + (b[0] - a[0]) * k) + hex2(a[1] + (b[1] - a[1]) * k) + hex2(a[2] + (b[2] - a[2]) * k)

/** Скалы по сиду: внутри `BAY`, не ближе `ROCKS.clearance` к краю и к воротам, не друг на друге. */
const placeRocks = (s: number): Rock[] => {
  const r = rng(s * 7919 + 13)
  const names = [...ROCK_NAMES]
  const out: Rock[] = []
  const c = ROCKS.clearance
  for (let tries = 0; out.length < ROCKS.count && tries < 400; tries++) {
    const x = BAY.left + c + r() * (BAY.right - BAY.left - 2 * c)
    const z = ROCKS.far + r() * (ROCKS.near - ROCKS.far)
    const rad = 1.2 + r() * 1.1
    if (Math.hypot(x - GATE.x, z - GATE.z) < c + 10) continue
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + rad + 7)) continue
    const name = names.splice(Math.floor(r() * names.length), 1)[0] ?? "Камень " + (out.length + 1)
    out.push({ name, x, z, r: rad })
  }
  return out
}

/** Скала на сцене: камень из двух-трёх сфер, кольцо пены, сколько она сейчас «проступила» (0…1). */
type RockView = { rock: Rock; node: Node; stones: Mesh[]; mat: Material; foam: Mesh; shown: number; key: number }

/** Расставляет скалы по `seed` на событие `night`, проявляет их в луче и при молнии, держит гавань.
 *  Только читает `spot`, `lamp`, `flash`, `seed`. Подключает `src/boot.ts`. */
export class Bay extends System<"bay"> {
  private views: RockView[] = []
  private foamTex!: Texture
  private darkRock!: Material
  private quayLamps: Mesh[] = []
  private quayGlow = 0
  private quayKey = -1

  protected onAttach(): void {
    this.foamTex = foamTexture()
    this.darkRock = Material.lit({ color: mix(LOOK.rockDark, LOOK.rockLit, 0), roughness: 0.95 })
    this.buildHarbor()
    this.build(seed.value)
    bus.on("night", (s) => this.build(s))
    bus.on("ship", (_id, state) => {
      if (state === "docked") this.quayGlow = 1
    })
  }

  /** Молы, огни на их концах и причал — у ворот `HARBOR`, ближе к берегу. */
  private buildHarbor(): void {
    const scene = this.scene
    const stone = Material.lit({ color: LOOK.mole, roughness: 0.95 })
    const quay = Material.lit({ color: LOOK.quay, roughness: 0.95 })
    const half = HARBOR.width / 2 + 0.8
    const len = HARBOR.moleLen
    for (const side of [-1, 1]) {
      const x = HARBOR.x + side * half
      scene.add(
        Mesh.box({
          name: "harbor-mole",
          position: [x, 0.5, HARBOR.z + len / 2],
          scale: [1.6, 1.2, len],
          material: stone,
          castShadows: false,
        }),
        Mesh.cylinder({
          name: "harbor-post",
          radius: 0.2,
          position: [x, 1.9, HARBOR.z + 0.3],
          scale: [1, 1.8, 1],
          material: stone,
          castShadows: false,
        }),
        Mesh.sphere({
          name: "harbor-light",
          radius: 0.35,
          position: [x, 2.95, HARBOR.z + 0.3],
          material: Material.unlit({ color: side < 0 ? LOOK.lampRed : LOOK.lampGreen }),
          castShadows: false,
        }),
        Mesh.sphere({
          name: "harbor-light-glow",
          radius: 0.7,
          position: [x, 2.95, HARBOR.z + 0.3],
          material: Material.unlit({ color: (side < 0 ? LOOK.lampRed : LOOK.lampGreen) + "40", transparent: true }),
          castShadows: false,
        }),
      )
    }
    scene.add(
      Mesh.box({
        name: "harbor-quay",
        position: [HARBOR.x, 0.5, HARBOR.z + len + 1],
        scale: [HARBOR.width + 8, 1.2, 2.5],
        material: quay,
        castShadows: false,
      }),
    )
    for (const dx of [-3.5, 0, 3.5]) {
      const m = Mesh.sphere({
        name: "harbor-quay-lamp",
        radius: 0.4,
        position: [HARBOR.x + dx, 1.9, HARBOR.z + len + 0.6],
        material: Material.unlit({ color: LOOK.lampWarm + "90", transparent: true }),
        castShadows: false,
      })
      this.quayLamps.push(m)
      scene.add(m)
    }
  }

  /** Скалы ночи по сиду: старые убрать, новые поставить (`rocks` — для кораблей). */
  private build(s: number): void {
    for (const v of this.views) {
      this.scene.remove(v.node, v.foam)
      v.node.destroy()
      v.foam.destroy()
    }
    this.views = []
    rocks.length = 0
    revealLeft.length = 0
    rocks.push(...placeRocks(s))
    const r = rng(s * 31 + 5)
    rocks.forEach((rock, i) => {
      // в тени — общий тёмный материал; проявляясь — свой, со свечением и цветом от «проявленности»
      const mat = Material.lit({ color: mix(LOOK.rockDark, LOOK.rockLit, 0), roughness: 0.95, emissive: LOOK.rockGlow })
      const dark = this.darkRock
      const node = new Node()
      node.name = "rock"
      node.position = [rock.x, 0, rock.z]
      node.eulerAngles = [0, r() * 360, 0]
      const h = 1 + r() * 0.8
      node.add(
        Mesh.sphere({ name: "rock-stone", radius: 1, position: [0, 0.1, 0], scale: [rock.r, rock.r * h, rock.r * 0.85], material: dark }),
        Mesh.sphere({
          name: "rock-stone",
          radius: 1,
          position: [rock.r * 0.7, 0, rock.r * 0.3],
          scale: [rock.r * 0.6, rock.r * 0.6 * h, rock.r * 0.55],
          material: dark,
        }),
        Mesh.sphere({
          name: "rock-stone",
          radius: 1,
          position: [-rock.r * 0.5, 0, -rock.r * 0.5],
          scale: [rock.r * 0.45, rock.r * 0.4, rock.r * 0.5],
          material: dark,
        }),
      )
      const foam = Mesh.plane({
        name: "rock-foam",
        normal: [0, 1, 0],
        position: [rock.x, 0.07, rock.z],
        scale: rock.r * 3.4,
        material: Material.unlit({ color: "#ffffff00", map: this.foamTex, transparent: true }),
        castShadows: false,
      })
      foam.visible = false
      this.scene.add(node, foam)
      const stones = node.children.filter((c): c is Mesh => c instanceof Mesh)
      this.views.push({ rock, node, stones, mat, foam, shown: 0, key: -1 })
      evt("rock", i, "x=" + rock.x.toFixed(1), "z=" + rock.z.toFixed(1), "r=" + rock.r.toFixed(1))
    })
  }

  update(dt: number): void {
    const s = spot.value
    const R = beamRadius(lamp.value)
    const fl = flash.value
    const k = 1 - Math.exp(-REVEAL_RATE * Math.min(dt, 0.1))
    // туман: вне луча скала уходит под воду целиком (в тихий вечер — горбик-подсказка)
    const fogK = Math.max(0, Math.min(1, (weather.value.fog - ROCKS.fogFrom) / (ROCKS.fogHidden - ROCKS.fogFrom)))
    const fogQ = Math.round(fogK * 8)
    this.views.forEach((v, i) => {
      if (revealLeft[i] > 0) revealLeft[i] -= Math.min(dt, 0.1)
      const inBeam = Math.hypot(v.rock.x - s.x, v.rock.z - s.z) < R + v.rock.r
      v.shown += ((inBeam || revealLeft[i] > 0 ? 1 : 0) - v.shown) * k
      const vis = Math.max(v.shown, Math.min(1, fl * 1.6))
      const vk = Math.round(vis * 32)
      const key = vk + 33 * fogQ
      if (key === v.key) return
      v.key = key
      const q = vk / 32
      const sink = (1 - q) * (fogQ / 8)
      v.mat.color = mix(LOOK.rockDark, LOOK.rockLit, q)
      for (const m of v.stones) m.material = vk >= 4 ? v.mat : this.darkRock
      // вне луча скала оседает в воду — над водой лишь горбик, в тумане уходит под воду совсем
      v.node.scale = [1, 0.45 + 0.55 * q, 1]
      v.node.position = [v.rock.x, -sink * (v.rock.r * 1.2 + 0.4), v.rock.z]
      v.node.visible = sink < 0.99
      v.foam.visible = vk > 0
      v.foam.material.color = "#ffffff" + hex2(220 * q)
    })
    // огни причала: вспыхивают, когда корабль вошёл в гавань, и мягко гаснут до дежурных
    if (this.quayGlow > 0) this.quayGlow = Math.max(0, this.quayGlow - Math.min(dt, 0.1) / 4)
    const qk = Math.round(this.quayGlow * 16)
    if (qk !== this.quayKey) {
      this.quayKey = qk
      const g = qk / 16
      for (const m of this.quayLamps) {
        m.material.color = LOOK.lampWarm + hex2(140 + 115 * g)
        m.scale = 1 + g * 1.5
      }
    }
  }
}
