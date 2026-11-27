// Корабли: потерян / в луче / в гавани / разбит (и «переждал» на рассвете); руление «иди к пятну» с
// ограниченной скоростью поворота, без физики — только расстояния до пятна, скал и ворот. Единственный
// писатель `fleet`; шлёт `ship`, `call`, `warn` (`core/events.ts`). Один тип — рыбацкая лодка из
// примитивов: корпус, рубка, мачта и фонарь-огонёк (его видно на всём заливе). Качание — `waveAt`.
import { BAY, HARBOR, SHIP, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { STAGES } from "../core/night"
import type { ShipInfo, ShipState } from "../core/report"
import { clock } from "../core/clock"
import { fleet, flash, lamp, nightTime, phase, spot, stage, weather } from "../core/state"
import { waveAt } from "../core/wave"
import { Bay, GATE, GATE_RADIUS, foamTexture, inGate, revealRock, rng, rocks } from "./bay"

const NAMES = [
  "Чайка", "Надежда", "Пеликан", "Старый Ворон", "Ласточка", "Тихоня", "Марта", "Звёздочка", "Бриз",
  "Святой Пётр", "Селёдка", "Утренняя", "Капля", "Норд", "Сонная Сельдь", "Добрый Ветер", "Ёрш", "Вера",
]

/** Тонкая настройка лодки, которой нет в `SHIP` (там — ощущение руления). */
const BOAT = {
  /** с — между появлениями кораблей (плюс случайная добавка `spawnJitter`). */
  spawnGap: 5,
  spawnJitter: 4,
  /** м — ближе этого к цели корабль сбавляет ход (не кружит вокруг пятна). */
  arrive: 5,
  /** м — если пятно ближе этого к воротам, корабль в луче правит прямо в ворота. */
  gateLure: 14,
  /** рад/с — как сильно гуляет курс потерянного. */
  wander: 0.18,
  /** м — отступ от края акватории, у которого потерянный поворачивает обратно. */
  margin: 3,
  /** с — между зовами потерянного (плюс случайная добавка). */
  callGap: 9,
  callJitter: 7,
  /** м/с — ход в гавани (сам, без луча) и шлюпки после крушения. */
  harborSpeed: 2.2,
  lifeboatSpeed: 1.1,
  /** с — сколько тонет разбитый, и сколько гребёт шлюпка. */
  sink: 5,
  lifeboat: 22,
  /** с — всплеск крушения: вспышка и кольцо пены в точке удара; сколько показана скала после удара. */
  splash: 2.4,
  rockReveal: 4,
  /** Крупнее к горизонту: у дальнего края лодка ×(1 + farScale), ореол фонаря ещё ×(1 + farGlow). */
  farScale: 0.7,
  farGlow: 0.7,
  /** Наибольший шаг симуляции, с (при ускорении ночи кадр делится на шаги). */
  step: 1 / 30,
}

const LOOK = {
  hull: "#8f5f4a",
  deck: "#cbbfa6",
  cabin: "#e6dcc6",
  mast: "#3b3630",
  lantern: "#ffd36b",
  glow: "#ffcf6a3c",
  lifeboat: "#ff8a45",
  lifeGlow: "#ffd06a50",
  splash: "#fff3d8",
}

type Boat = {
  info: ShipInfo
  node: Node
  lantern: Mesh
  glow: Mesh
  x: number
  z: number
  /** Курс, рад: направление (sin h, cos h) по (x, z); 0 — к берегу (+z). */
  h: number
  speed: number
  /** с — сколько ещё держит курс к пятну после выхода из луча. */
  memory: number
  callIn: number
  wanderPhase: number
  /** Скалы, о которых уже гудел (до отхода от каждой). */
  warned: Set<number>
  /** с — сколько прошло после крушения. */
  sunk: number
  lifeboat: Node | null
  lifeboatAt: { x: number; z: number }
  /** Всплеск крушения: вспышка и кольцо пены (пока идёт `splash` с). */
  splash: { flash: Mesh; ring: Mesh; at: { x: number; z: number } } | null
}

/** Места у причала (сдвиг по x, ряд от причала). */
const DOCK_SLOTS: [number, number][] = [[0, 0], [-2.3, 0], [2.3, 0], [-1.2, 1], [1.2, 1]]

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")
const rad = (d: number): number => (d * Math.PI) / 180
const deg = (r: number): number => (r * 180) / Math.PI
const wrap = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI
  while (a < -Math.PI) a += 2 * Math.PI
  return a
}

/** Лодка из примитивов, нос — по +z. */
const boatNode = (id: number, mats: Record<string, Material>): { node: Node; lantern: Mesh; glow: Mesh } => {
  const node = new Node()
  node.name = "ship-" + id
  const lantern = Mesh.sphere({ name: "ship-lantern", radius: 0.36, position: [0, 2.9, 0.2], material: mats.lantern, castShadows: false })
  const glow = Mesh.sphere({ name: "ship-glow", radius: 0.85, position: [0, 2.9, 0.2], material: mats.glow, castShadows: false })
  node.add(
    Mesh.box({ name: "ship-hull", position: [0, 0.35, 0], scale: [1.5, 0.8, 4.2], material: mats.hull }),
    Mesh.box({ name: "ship-bow", position: [0, 0.45, 2.3], eulerAngles: [0, 45, 0], scale: [1.06, 0.7, 1.06], material: mats.hull }),
    Mesh.box({ name: "ship-deck", position: [0, 0.78, 0], scale: [1.3, 0.06, 4.0], material: mats.deck }),
    Mesh.box({ name: "ship-cabin", position: [0, 1.25, -0.8], scale: [1.0, 0.9, 1.3], material: mats.cabin }),
    Mesh.cylinder({ name: "ship-mast", radius: 0.07, position: [0, 1.9, 0.2], scale: [1, 2.2, 1], material: mats.mast }),
    lantern,
    glow,
  )
  return { node, lantern, glow }
}

/** Спавнит корабли по этапу ночи (`STAGES[].ships` — сколько на заливе одновременно), ведёт их к
 *  пятну, проверяет скалы и ворота. Читает `spot`, `lamp`, `seed`, `stage`, `weather`, `flash`;
 *  пишет только `fleet`. Подключает `src/boot.ts` после `Bay`. */
export class Ships extends System<"ships"> {
  static after = [Bay]
  private boats: Boat[] = []
  private mats!: Record<string, Material>
  private r: () => number = rng(1)
  private names: string[] = []
  private nextId = 1
  private spawnIn = 0
  private t = 0
  private flashKey = -1
  private ringTex!: Texture

  protected onAttach(): void {
    this.mats = {
      hull: Material.lit({ color: LOOK.hull, roughness: 0.8 }),
      deck: Material.lit({ color: LOOK.deck, roughness: 0.9 }),
      cabin: Material.lit({ color: LOOK.cabin, roughness: 0.9 }),
      mast: Material.lit({ color: LOOK.mast, roughness: 0.9 }),
      lantern: Material.unlit({ color: LOOK.lantern }),
      glow: Material.unlit({ color: LOOK.glow, transparent: true }),
      lifeboat: Material.lit({ color: LOOK.lifeboat, roughness: 0.8, emissive: "#5a2a10" }),
      lifeGlow: Material.unlit({ color: LOOK.lifeGlow, transparent: true }),
    }
    this.ringTex = foamTexture()
    bus.on("night", (s) => this.reset(s))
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
    this.names = [...NAMES]
    this.nextId = 1
    this.spawnIn = 0
    this.t = 0
    fleet.value = []
  }

  private removeBoat(b: Boat): void {
    this.scene.remove(b.node)
    b.node.destroy()
    if (b.lifeboat) {
      this.scene.remove(b.lifeboat)
      b.lifeboat.destroy()
    }
    this.removeSplash(b)
  }

  private removeSplash(b: Boat): void {
    if (!b.splash) return
    this.scene.remove(b.splash.flash, b.splash.ring)
    b.splash.flash.destroy()
    b.splash.ring.destroy()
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
    evt("ship", b.info.id, next, "x=" + b.x.toFixed(1), "z=" + b.z.toFixed(1))
    if (publish) this.publish()
    bus.emit("ship", b.info.id, next, prev)
  }

  /** Новый корабль у горизонта: место, курс к берегу и имя — по сиду. */
  private spawn(): void {
    const r = this.r
    const id = this.nextId++
    const name = this.names.length ? this.names.splice(Math.floor(r() * this.names.length), 1)[0] : "Лодка " + id
    // у горизонта, не прямо у скалы (у неё нужно время, чтобы успеть посветить)
    const z = BAY.far + 1
    let x = 0
    for (let i = 0; i < 12; i++) {
      x = BAY.left + 6 + r() * (BAY.right - BAY.left - 12)
      if (rocks.every((rk) => Math.hypot(rk.x - x, rk.z - z) > rk.r + SHIP.warnRadius + 3)) break
    }
    const tx = -14 + r() * 28
    const h = Math.atan2(tx - x, BAY.near - z)
    const { node, lantern, glow } = boatNode(id, this.mats)
    this.scene.add(node)
    const info: ShipInfo = { id, name, kind: "fishing", state: "lost", lostTimes: 0 }
    const b: Boat = {
      info, node, lantern, glow, x, z, h,
      speed: SHIP.drift,
      memory: 0,
      callIn: BOAT.callGap * 0.5 + r() * BOAT.callJitter,
      wanderPhase: r() * 10,
      warned: new Set(),
      sunk: 0,
      lifeboat: null,
      lifeboatAt: { x, z },
      splash: null,
    }
    this.boats.push(b)
    evt("ship", id, "lost", "x=" + x.toFixed(1), "z=" + z.toFixed(1), "name=" + name.replace(/ /g, "_"))
    this.publish()
    bus.emit("ship", id, "lost", null)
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
    if (live) {
      const want = STAGES.find((s) => s.stage === stage.value)?.ships ?? 0
      const active = this.boats.filter((b) => b.info.state === "lost" || b.info.state === "lit").length
      this.spawnIn -= dt
      if (active < want && this.spawnIn <= 0) {
        this.spawn()
        this.spawnIn = BOAT.spawnGap + this.r() * BOAT.spawnJitter
      }
    }
    const s = spot.value
    const R = beamRadius(lamp.value)
    const cur = weather.value.current
    let changed = false
    for (const b of this.boats) {
      const st = b.info.state
      if (st === "wrecked") {
        this.wreckStep(b, dt)
        continue
      }
      if (st === "docked") {
        this.harborStep(b, dt)
        continue
      }
      if (st === "waited" || !live) continue

      // в луче: пятно рядом — держит курс на него ещё SHIP.memory с после выхода
      const inBeam = Math.hypot(b.x - s.x, b.z - s.z) < R
      if (inBeam) {
        b.memory = SHIP.memory
        if (st === "lost") this.setState(b, "lit")
      } else if (st === "lit") {
        b.memory -= dt
        if (b.memory <= 0) this.setState(b, "lost")
      }

      if (b.info.state === "lit") {
        // пятно у ворот — лодка видит вход и правит прямо в него
        const lure = Math.hypot(s.x - GATE.x, s.z - GATE.z) < BOAT.gateLure
        const tx = lure ? GATE.x : s.x
        const tz = lure ? GATE.z : s.z
        const d = Math.hypot(tx - b.x, tz - b.z)
        this.turnTo(b, Math.atan2(tx - b.x, tz - b.z), dt)
        const want = lure ? SHIP.speed : SHIP.speed * Math.min(1, d / BOAT.arrive)
        b.speed += (Math.max(want, 0.25) - b.speed) * Math.min(1, dt * 2)
      } else {
        // потерян: медленный дрейф, курс гуляет, у края — обратно в залив
        b.h = wrap(b.h + Math.sin(this.t * 0.37 + b.wanderPhase) * BOAT.wander * dt)
        const m = BOAT.margin
        if (b.x < BAY.left + m || b.x > BAY.right - m || b.z < BAY.far || b.z > BAY.near - m) {
          this.turnTo(b, Math.atan2(0 - b.x, (BAY.near + BAY.far) / 2 - b.z), dt)
        }
        b.speed += (SHIP.drift - b.speed) * Math.min(1, dt * 0.8)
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
        b.x += cur.x * dt
        b.z += cur.z * dt
      }
      b.x = Math.max(BAY.left, Math.min(BAY.right, b.x))
      b.z = Math.max(BAY.far, b.z)

      // ворота гавани
      if (inGate(b.x, b.z)) {
        this.setState(b, "docked")
        continue
      }
      if (b.z > BAY.near && Math.hypot(b.x - GATE.x, b.z - GATE.z) > GATE_RADIUS) b.z = Math.min(b.z, BAY.near + 2)
      // молы: мимо ворот в гавань не пройти
      if (b.z > GATE.z - 1 && Math.abs(b.x - HARBOR.x) < HARBOR.width / 2 + 2) b.z = GATE.z - 1

      // скалы: тревожный гудок заранее, крушение вплотную
      for (let i = 0; i < rocks.length; i++) {
        const rk = rocks[i]
        const d = Math.hypot(b.x - rk.x, b.z - rk.z)
        if (d < rk.r + SHIP.hitRadius) {
          b.speed = 0
          this.wreck(b, i)
          break
        }
        if (d < rk.r + SHIP.warnRadius && !b.warned.has(i)) {
          b.warned.add(i)
          b.info.nearMiss = rk.name
          changed = true
          evt("warn", b.info.id, "rock=" + i)
          bus.emit("warn", b.info.id)
        } else if (b.warned.has(i) && d > rk.r + SHIP.warnRadius + 3) b.warned.delete(i)
      }
    }
    if (changed) this.publish()
  }

  /** Удар о скалу `i`: вспышка и кольцо пены между лодкой и скалой, скала проступает и без луча. */
  private wreck(b: Boat, i: number): void {
    const rk = rocks[i]
    const d = Math.max(0.01, Math.hypot(b.x - rk.x, b.z - rk.z))
    const at = { x: rk.x + ((b.x - rk.x) / d) * rk.r, z: rk.z + ((b.z - rk.z) / d) * rk.r }
    const flash = Mesh.sphere({
      name: "wreck-flash",
      radius: 1,
      position: [at.x, 1.2, at.z],
      material: Material.unlit({ color: LOOK.splash + "e0", transparent: true }),
      castShadows: false,
    })
    const ring = Mesh.plane({
      name: "wreck-foam",
      normal: [0, 1, 0],
      position: [at.x, 0.12, at.z],
      scale: 3,
      material: Material.unlit({ color: "#ffffffff", map: this.ringTex, transparent: true }),
      castShadows: false,
    })
    this.scene.add(flash, ring)
    b.splash = { flash, ring, at }
    revealRock(i, BOAT.rockReveal)
    evt("wreck", b.info.id, "rock=" + i, "x=" + at.x.toFixed(1), "z=" + at.z.toFixed(1))
    this.setState(b, "wrecked")
  }

  private turnTo(b: Boat, target: number, dt: number): void {
    const max = rad(SHIP.turnRate) * dt
    b.h = wrap(b.h + Math.max(-max, Math.min(max, wrap(target - b.h))))
  }

  /** В гавани: дальше сам — к причалу за воротами, сбавляя ход. */
  private harborStep(b: Boat, dt: number): void {
    // место у причала — по порядку прихода: три в ряд у причала, дальше второй ряд ближе к воротам
    const slot = this.boats.filter((o) => o.info.state === "docked").indexOf(b)
    const [dx, row] = DOCK_SLOTS[slot % DOCK_SLOTS.length]
    const tx = GATE.x + dx
    const tz = GATE.z + HARBOR.moleLen - 3.6 - row * 2.6
    const d = Math.hypot(tx - b.x, tz - b.z)
    if (d < 0.3) return
    this.turnTo(b, Math.atan2(tx - b.x, tz - b.z), dt)
    const v = BOAT.harborSpeed * Math.min(1, d / 3)
    b.x += Math.sin(b.h) * v * dt
    b.z += Math.cos(b.h) * v * dt
  }

  /** Разбит: крен и погружение; команда уходит на шлюпке к гавани. */
  private wreckStep(b: Boat, dt: number): void {
    b.sunk += dt
    if (b.splash && b.sunk > BOAT.splash) this.removeSplash(b)
    if (!b.lifeboat && b.sunk > 0.6) {
      const lb = new Node()
      lb.name = "lifeboat"
      lb.add(
        Mesh.box({ name: "lifeboat-hull", position: [0, 0.25, 0], scale: [1.1, 0.5, 2.2], material: this.mats.lifeboat }),
        Mesh.sphere({ name: "lifeboat-lamp", radius: 0.26, position: [0, 1.0, 0.4], material: this.mats.lantern, castShadows: false }),
        Mesh.sphere({ name: "lifeboat-glow", radius: 0.9, position: [0, 1.0, 0.4], material: this.mats.lifeGlow, castShadows: false }),
      )
      b.lifeboatAt = { x: b.x + Math.cos(b.h) * 2.2, z: b.z - Math.sin(b.h) * 2.2 }
      this.scene.add(lb)
      b.lifeboat = lb
      evt("lifeboat", b.info.id)
    }
    if (b.lifeboat) {
      const p = b.lifeboatAt
      const d = Math.hypot(GATE.x - p.x, GATE.z - p.z)
      if (d > 1 && b.sunk < BOAT.lifeboat) {
        p.x += ((GATE.x - p.x) / d) * BOAT.lifeboatSpeed * dt
        p.z += ((GATE.z - p.z) / d) * BOAT.lifeboatSpeed * dt
      } else b.lifeboat.visible = false
    }
  }

  /** Узлы — по состоянию: качание в такт воде, фонарь (мигает у потерянного), крен разбитого. */
  private draw(): void {
    const t = nightTime.value
    const wind = weather.value.wind
    for (const b of this.boats) {
      const w = waveAt(b.x, b.z, t, wind)
      const st = b.info.state
      let y = w.y
      let roll = deg(w.roll)
      let pitch = deg(w.pitch)
      if (st === "wrecked") {
        const k = Math.min(1, b.sunk / BOAT.sink)
        roll += 38 * Math.min(1, b.sunk / 1.2)
        pitch += 14 * k
        y -= 2.6 * k * k
        b.node.visible = k < 1
      }
      b.node.position = [b.x, y, b.z]
      // к горизонту крупнее — лодку и огонёк видно и у дальнего края
      const far = Math.max(0, Math.min(1, (-b.z - 30) / 45))
      b.node.scale = 1 + BOAT.farScale * far
      b.node.eulerAngles = [pitch, deg(b.h), roll]
      // фонарь: потерянный мигает, в луче — ровный и ярче, разбитый гаснет
      const on =
        st === "wrecked" ? b.sunk < 0.5 : st === "lost" ? (this.t * 1.4 + b.info.id * 0.37) % 1 < 0.62 : true
      b.lantern.visible = on
      b.glow.visible = on
      b.glow.scale = (st === "lit" || st === "docked" ? 1.2 : 1) * (1 + BOAT.farGlow * far)
      if (b.splash) {
        const k = Math.min(1, b.sunk / BOAT.splash)
        b.splash.flash.scale = 0.8 + 2.4 * Math.min(1, k * 5)
        b.splash.flash.material.color = LOOK.splash + hex2(235 * Math.max(0, 1 - k * 1.6))
        b.splash.ring.scale = 4 + 10 * Math.sqrt(k)
        b.splash.ring.material.color = "#ffffff" + hex2(255 * (1 - k))
      }
      if (b.lifeboat && b.lifeboat.visible) {
        const p = b.lifeboatAt
        const lw = waveAt(p.x, p.z, t, wind)
        b.lifeboat.position = [p.x, lw.y, p.z]
        b.lifeboat.scale = 1 + BOAT.farScale * Math.max(0, Math.min(1, (-p.z - 30) / 45))
        b.lifeboat.eulerAngles = [deg(lw.pitch), deg(Math.atan2(GATE.x - p.x, GATE.z - p.z)), deg(lw.roll)]
      }
    }
    // молния — корпуса видны на весь залив
    const fk = Math.round(flash.value * 16)
    if (fk !== this.flashKey) {
      this.flashKey = fk
      const k = fk / 16
      this.mats.hull.color = k > 0 ? "#f0d8c8" : LOOK.hull
      this.mats.cabin.color = k > 0 ? "#ffffff" : LOOK.cabin
    }
  }
}
