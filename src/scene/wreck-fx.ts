// Крушение для крупного плана ролика (#103, `VIDEO.wreck`): вспышка удара, высокий веер брызг и водяная
// пыль, щепки и доски разлетаются и плавают, сломанная рея с клоком паруса падает в воду, кольца пены
// и пятно пены вокруг тонущего. Только картинка: ГПСЧ свой (сиды частиц — по счёту крушений), `[evt]`,
// корабли и ночь не трогает. Владелец — `Ships` (`ships.ts`): создаёт узлы только при `VIDEO.wreck`,
// `start` — на удар, `draw` — каждый кадр отрисовки (время — `sunk` разбитого, с).
import { waveAt, type WavePoint } from "../core/wave"
import { foamTexture } from "./bay"

const FX = {
  /** Вспышка удара: тёплый белый свет (лм, м) и HDR-искра под bloom, с. */
  light: 600000,
  lightRange: 16,
  lightLife: 0.35,
  /** Веер брызг: капель за удар, м/с, жизнь, с. */
  spray: 380,
  sprayV: [6, 14] as [number, number],
  /** Водяная пыль: клубы над местом удара. */
  mist: 46,
  /** Щепки и доски (меши-частицы, лежат на воде и плавают): мелкие и крупные. */
  chips: 34,
  planks: 12,
  /** Кольца пены: сколько, задержка между ними, с, жизнь, с, радиус к концу, м. */
  rings: 4,
  ringGap: 0.45,
  ringLife: 3.2,
  ringR: 16,
  /** Пятно пены вокруг тонущего: радиус, м, жизнь, с. */
  patchR: 7,
  patchLife: 11,
  /** Рея: длина, м; с — сколько держится на воде, прежде чем уйти вниз. */
  spar: 2.6,
  sparFloat: 9,
}

const SPRAY = "#e6eef6"
const WOOD = "#7a5638"
const WOOD2 = "#a37a52"

const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }
const V: [number, number, number] = [0, 0, 0]
const v3 = (x: number, y: number, z: number): [number, number, number] => {
  V[0] = x
  V[1] = y
  V[2] = z
  return V
}
const hex2 = (a: number): string => Math.max(0, Math.min(255, Math.round(a))).toString(16).padStart(2, "0")
const smooth = (k: number): number => {
  const c = Math.max(0, Math.min(1, k))
  return c * c * (3 - 2 * c)
}

/** Пятно пены: мягкий рваный диск (середина гуще, края кружевом). */
const patchTexture = (): Texture => {
  const N = 96
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N - 0.5
      const y = (j + 0.5) / N - 0.5
      const r = Math.hypot(x, y) * 2
      const a = Math.atan2(y, x)
      // кружево: несколько гармоник по углу и радиусу, без ГПСЧ
      const lace = 0.5 + 0.5 * Math.sin(a * 5 + r * 6) * Math.sin(a * 3 - r * 9 + 1.3)
      const edge = 1 - smooth((r - 0.55) / 0.45)
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * edge * (0.35 + 0.65 * lace) * (r < 1 ? 1 : 0))
    }
  return Texture.fromPixels(N, N, px)
}

export class WreckFx {
  private on = false
  private n = 0
  private at = { x: 0, z: 0 }
  private bx = 0
  private bz = 0
  /** Курс лодки и сторона «от скалы» (единичный вектор по x, z). */
  private ax = 0
  private az = 1
  private light: Light
  private spark: Particles
  private spray: Particles
  private mist: Particles
  private chips: Particles
  private planks: Particles
  private rings: Mesh[] = []
  private ringMats: Material[] = []
  private patch: Mesh
  private patchMat: Material
  private spar: Node
  private sp = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, a: 0, r: 0, w: 0, yaw: 0, wet: -1 }

  constructor(scene: Scene) {
    this.light = Light.point({ color: "#ffe9c8", intensity: 0, range: FX.lightRange })
    this.light.name = "wreck-fx-light"
    // искра удара: несколько крупных HDR-пятен, раздуваются и гаснут за доли секунды
    this.spark = new Particles({
      render: "quad",
      blend: "add",
      soft: true,
      emissive: 2,
      color: "#fff2dc",
      size: curve(1).from(1).to(3.6),
      opacity: curve(1).from(0.7).via(0.3, 0.45).to(0),
      maxParticles: 10,
      rate: 0,
      space: "world",
      lifetime: { min: 0.22, max: 0.38 },
      shape: { type: "sphere", radius: 0.4 },
      startVelocity: { speed: { min: 0, max: 0.5 } },
      order: 3,
    })
    this.spark.name = "wreck-fx-spark"
    // веер брызг: вытянутые по скорости капли, взлетают высоко и падают обратно
    this.spray = new Particles({
      render: "stretch",
      stretch: 0.035,
      color: SPRAY,
      emissive: 0.6,
      size: { min: 0.035, max: 0.09 },
      opacity: curve(1).from(0.95).via(0.6, 0.8).to(0),
      maxParticles: FX.spray + 20,
      rate: 0,
      space: "world",
      gravity: 9.8,
      drag: 0.35,
      lifetime: { min: 1.0, max: 1.9 },
      shape: { type: "cone", radius: 0.9, angle: 0.42, thickness: 1 },
      startVelocity: { speed: { min: FX.sprayV[0], max: FX.sprayV[1] } },
      order: 2,
    })
    this.spray.name = "wreck-fx-spray"
    // водяная пыль: мягкие клубы, растут и тают, ветер сносит
    this.mist = new Particles({
      render: "quad",
      soft: true,
      color: "#dfe8f2",
      size: curve(1).from(0.8).to(3.4),
      opacity: curve(1).from(0).via(0.1, 0.24).to(0),
      maxParticles: FX.mist + 8,
      rate: 0,
      space: "world",
      gravity: 0.6,
      drag: 1.4,
      lifetime: { min: 1.6, max: 2.6 },
      shape: { type: "hemisphere", radius: 1.4 },
      startVelocity: { speed: { min: 1.5, max: 4.5 } },
      noise: { strength: 0.6, frequency: 0.4, speed: 0.3, ramp: 1 },
      order: 1,
    })
    this.mist.name = "wreck-fx-mist"
    // щепки и доски: летят, кувыркаются, ложатся на воду; к концу жизни тают (масштаб)
    const wood = (name: string, geo: Geometry, color: string, n: number, size: number, life: number): Particles => {
      const p = new Particles({
        mesh: geo,
        material: Material.lit({ color, roughness: 0.9 }),
        size: curve(size).from(1).via(0.85, 1).to(0),
        maxParticles: n + 4,
        rate: 0,
        space: "world",
        gravity: 9.8,
        drag: 0.3,
        lifetime: { min: life * 0.8, max: life },
        shape: { type: "sphere", radius: 0.6 },
        startVelocity: { speed: { min: 2.5, max: 7.5 }, spread: 0.9, dir: [0, 1, 0] },
        angularVelocity: { min: [-2.5, -1.5, -2.5], max: [2.5, 1.5, 2.5] },
        ground: { height: 0.02, radius: 0.04, bounce: 0.12, friction: 0.6 },
      })
      p.name = name
      return p
    }
    this.chips = wood("wreck-fx-chips", Geometry.box([0.12, 0.05, 0.42]), WOOD2, FX.chips, 1, 12)
    this.planks = wood("wreck-fx-planks", Geometry.box([0.26, 0.07, 1.5]), WOOD, FX.planks, 1, 14)
    // кольца пены — расходятся одно за другим
    const ringTex = foamTexture(0.16)
    for (let i = 0; i < FX.rings; i++) {
      const m = Material.unlit({ color: "#ffffff00", map: ringTex, transparent: true, depthWrite: false })
      const r = Mesh.plane({ name: "wreck-fx-ring", normal: [0, 1, 0], material: m, castShadows: false })
      r.visible = false
      this.rings.push(r)
      this.ringMats.push(m)
    }
    this.patchMat = Material.unlit({ color: "#f4f8ff00", map: patchTexture(), transparent: true, depthWrite: false })
    this.patch = Mesh.plane({ name: "wreck-fx-patch", normal: [0, 1, 0], material: this.patchMat, castShadows: false })
    this.patch.visible = false
    // сломанная рея с клоком паруса
    this.spar = new Node()
    this.spar.name = "wreck-fx-spar"
    const pole = Mesh.box({ name: "wreck-fx-pole", scale: [0.11, 0.11, FX.spar], material: Material.lit({ color: WOOD, roughness: 0.9 }), castShadows: false })
    const rag = Mesh.plane({
      name: "wreck-fx-rag",
      normal: [1, 0, 0],
      position: [0, -0.45, 0.25],
      scale: [1, 0.85, 1.5],
      material: Material.lit({ color: "#e8cf98", roughness: 0.95, doubleSided: true }),
      castShadows: false,
    })
    rag.eulerAngles = [0, 0, 14]
    this.spar.add(pole, rag)
    this.spar.visible = false
    scene.add(this.light, this.spark, this.spray, this.mist, this.chips, this.planks, ...this.rings, this.patch, this.spar)
  }

  /** Удар: место на кромке скалы `at`, лодка `bx`, `bz` с курсом `h` (рад), верх мачты на `mastY` м. */
  start(at: { x: number; z: number }, bx: number, bz: number, h: number, mastY: number): void {
    this.on = true
    this.n++
    this.at.x = at.x
    this.at.z = at.z
    this.bx = bx
    this.bz = bz
    // от скалы к лодке — туда летит основной веер и падает рея
    const dx = bx - at.x
    const dz = bz - at.z
    const d = Math.max(0.01, Math.hypot(dx, dz))
    this.ax = dx / d
    this.az = dz / d
    const seed = 7001 + this.n * 131
    this.light.position = [at.x, 1.4, at.z]
    this.spark.seed = seed + 1
    this.spark.position = [at.x + this.ax * 0.4, 1.4, at.z + this.az * 0.4]
    this.spark.spawn(5)
    // веер чуть наклонён от скалы: вода отражается от камня назад, на лодку
    this.spray.seed = seed + 2
    this.spray.position = [at.x, 0.3, at.z]
    this.spray.lookAt([at.x + this.ax * 0.55, 1.3, at.z + this.az * 0.55], "y")
    this.spray.spawn(FX.spray)
    this.mist.seed = seed + 3
    this.mist.position = [at.x + this.ax * 0.6, 0.2, at.z + this.az * 0.6]
    this.mist.spawn(FX.mist)
    for (const [p, n, s] of [[this.chips, FX.chips, 4], [this.planks, FX.planks, 5]] as const) {
      p.seed = seed + s
      p.position = [(at.x + bx) / 2, 0.9, (at.z + bz) / 2]
      p.startVelocity = { speed: { min: 2.5, max: 7.5 }, spread: 0.8, dir: [this.ax * 0.6, 1, this.az * 0.6] }
      p.spawn(n)
    }
    // рея: срывается с верха мачты, летит от скалы и вбок, кувыркается
    const sp = this.sp
    const sx = Math.cos(h)
    const sz = -Math.sin(h)
    sp.x = bx - this.ax * 0.3
    sp.y = mastY
    sp.z = bz - this.az * 0.3
    sp.vx = this.ax * 1.4 + sx * 1.1
    sp.vy = 2.6
    sp.vz = this.az * 1.4 + sz * 1.1
    sp.a = 0
    sp.w = 210
    sp.yaw = (h * 180) / Math.PI + 90
    sp.wet = -1
    this.spar.visible = false
    for (const r of this.rings) r.visible = false
    this.patch.visible = false
  }

  /** Кадр: `s` с после удара, лодка нарисована в `px`, `pz`; `t` и `wind` — для волны. */
  draw(s: number, dt: number, px: number, pz: number, t: number, wind: number): void {
    if (!this.on) return
    // вспышка — резкий пик и быстрый спад
    const lk = s < FX.lightLife ? Math.pow(1 - s / FX.lightLife, 2) : 0
    this.light.intensity = FX.light * lk
    // кольца пены — от места удара, одно за другим
    const sy = waveAt(this.at.x, this.at.z, t, wind, wp).y + 0.28
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i]
      const k = (s - i * FX.ringGap) / FX.ringLife
      const vis = k > 0 && k < 1
      if (r.visible !== vis) r.visible = vis
      if (!vis) continue
      // внешние — шире, внутренние гуще; к концу тают
      const R = (2 + (FX.ringR - 2) * Math.sqrt(k)) * (1 - i * 0.14)
      r.position = v3(this.at.x, sy + 0.01 * i, this.at.z)
      r.scale = R
      r.material.color = "#ffffff" + hex2(225 * (1 - k) ** 1.3)
    }
    // пятно пены вокруг лодки: вскипает за ~1 с, держится, медленно тает
    const pk = s / FX.patchLife
    const pvis = pk < 1
    if (this.patch.visible !== pvis) this.patch.visible = pvis
    if (pvis) {
      const cx = this.at.x + (px - this.at.x) * 0.6
      const cz = this.at.z + (pz - this.at.z) * 0.6
      this.patch.position = v3(cx, waveAt(cx, cz, t, wind, wp).y + 0.24, cz)
      this.patch.scale = FX.patchR * (0.5 + 0.5 * smooth(s / 1.2) + 0.25 * pk)
      this.patch.eulerAngles = v3(0, s * 4, 0)
      this.patchMat.color = "#f4f8ff" + hex2(215 * smooth(s / 0.6) * (1 - smooth((pk - 0.45) / 0.55)))
    }
    this.drawSpar(s, dt, t, wind)
    if (s > FX.patchLife + 3) this.stop()
  }

  private drawSpar(s: number, dt: number, t: number, wind: number): void {
    // срывается не сразу — лодка сперва кренится на камень
    if (s < 0.22) return
    const sp = this.sp
    if (!this.spar.visible) this.spar.visible = true
    const step = Math.min(dt, 1 / 30)
    const wy = waveAt(sp.x, sp.z, t, wind, wp).y
    if (sp.wet < 0) {
      sp.vy -= 9.8 * step
      sp.x += sp.vx * step
      sp.y += sp.vy * step
      sp.z += sp.vz * step
      sp.a += sp.w * step
      sp.r = sp.a * 0.35
      if (sp.y <= wy + 0.05) {
        sp.wet = s
        sp.y = wy + 0.05
        sp.a = ((sp.a % 180) + 180) % 180
        sp.r = ((sp.r % 360) + 360) % 360
        if (sp.r > 270) sp.r -= 360
      }
      this.spar.position = v3(sp.x, sp.y, sp.z)
      this.spar.eulerAngles = v3(sp.a, sp.yaw, sp.r)
      return
    }
    // на воде: шлёпнулась, качается на волне, медленно дрейфует; потом уходит вниз
    const w = s - sp.wet
    sp.x += sp.vx * 0.12 * step * Math.exp(-w * 0.3)
    sp.z += sp.vz * 0.12 * step * Math.exp(-w * 0.3)
    // кувырок гаснет: шест ложится плашмя, клок паруса — на воду
    const ease = Math.min(1, step * 5)
    sp.a += ((sp.a > 90 ? 180 : 0) - sp.a) * ease
    sp.r += (90 - sp.r) * ease
    const down = Math.max(0, w - FX.sparFloat) * 0.35
    this.spar.position = v3(sp.x, wy + 0.04 - down, sp.z)
    this.spar.eulerAngles = v3(sp.a + (wp.pitch * 180) / Math.PI + 2 * Math.sin(w * 1.7), sp.yaw + 6 * Math.sin(w * 0.5), sp.r + ((wp.roll * 180) / Math.PI) * 1.5)
    if (down > 1) this.spar.visible = false
  }

  stop(): void {
    this.on = false
    this.light.intensity = 0
    this.spar.visible = false
    this.patch.visible = false
    for (const r of this.rings) r.visible = false
  }
}
