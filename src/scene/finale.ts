// Финал (рассвет): на событие `dawn` камера вылетает из фонарной комнаты, проходит над светлеющим
// заливом, разворачивается и садится на пейзаж — маяк на мысу, гавань с лодками у причала, за башней
// встаёт солнце. Дальше камера едва заметно плывёт, пока на экране итог. Ведёт пролёт `Timeline` со
// свободным значением 0…1 на часах игры (`clock: "game"`) — на всех хостах и в headless кадр в кадр.
// Солнце рассвета даёт длинные тёплые тени (`SUNLIGHT`): на старте пролёта солнце сцены пересоздаётся с
// тенями (`relight`), «Ещё ночь» возвращает луну без них. Сел на пейзаж — событие `landscape` (итог
// `ui/dawn.ts` проявляет журнал). «Ещё ночь» (`again`) — обратный пролёт (`BACK`): с пейзажа над гаванью к
// фонарю маяка, огонь заливает кадр тёплым светом (как вход в комнату во вступлении, `scene/intro.ts`), под
// полным светом — `startNight()`, камера на плане `CAMERA`, берег и солнце убраны, свет гаснет. Новая ночь
// без пролёта («Новая ночь» из паузы, сценарий ввода) — сразу на план.
import { LAMP } from "../core/controls"
import { bus, evt } from "../core/events"
import { startNight } from "../core/night"
import { phase } from "../core/state"
import { along, fly, shore, type Key, type Shore, type V3 } from "./shore"
import { ATMOS, CAMERA, MOON_DIR, RENDER, hex, relight, setFov } from "./world"

/** Пролёт до пейзажа, мс. */
const DURATION = 8200

/** После посадки камера ещё медленно плывёт к `DRIFT` за столько мс — пейзаж живой, не стоп-кадр. */
const DRIFT_MS = 40000

/** Ключи пролёта: из фонарной комнаты над заливом, разворот за гаванью, пейзаж с воды. Пейзаж — с
 *  моря за гаванью, почти на линии «гавань → маяк»: гавань с лодками у причала и маяк за ней — в
 *  правой половине кадра (x > 450 из 844), левая — море и небо под итогом `ui/dawn.ts`. Первый ключ —
 *  план ночи `CAMERA`. */
const PATH: Key[] = [
  { at: CAMERA.at, look: CAMERA.lookAt, fov: CAMERA.fov }, // в фонарной комнате — план ночи
  { at: [0, 20, -12], look: [0, 3, -48], fov: 58 }, // вылет над поручнем, залив под нами
  { at: [-10, 15, -40], look: [6, 3, -40], fov: 52 }, // над гаванью, лодки у причала
  { at: [-8, 8, -60], look: [14, 6, -26], fov: 48 }, // разворот за гаванью к маяку
  { at: [2, 5, -54], look: [21.1, 6, -21.6], fov: 46 }, // пейзаж: гавань и маяк справа, солнце рядом
]

/** Куда камера доплывает за `DRIFT_MS` после посадки: чуть ближе к гавани, кадр тот же. */
const DRIFT: Key = { at: [2.5, 5.2, -53.3], look: [21.3, 6.2, -21], fov: 45.5 }

/** Солнце над горизонтом за башней: диск и ореол (плоскость к камере пейзажа). Дальше `FOG.cutoff`. */
const SUN = { at: [240, 66, 1011] as V3, size: 34, glow: 520, disc: "#fff6e4" }

/** Солнце рассвета: низкое (~12°, тени ≈4,7 высоты предмета) и справа-спереди камеры пейзажа — тени домиков,
 *  деревьев, маяка и свай тянутся по траве и причалу влево и к зрителю, через кадр. Против света (с диска `SUN`) лица
 *  предметов к камере сами в тени и длинные тени не читаются — проверено. Тени — только у него:
 *  `quality` 1 — PCF, ~3 % кадра (2 — VSM: кладёт в карту каждого приёмника, с куполом неба и водой — дороже).
 *  `distance` — от камеры пейзажа хватает до маяка и домиков за ним. Направление ведётся от лунного к `dir`
 *  за первую часть пролёта (`turn`) — тени разворачиваются, а не прыгают. */
const SUNLIGHT = { dir: [0.547, -0.208, -0.811] as V3, quality: 1 as const, distance: 90, turn: 0.6 }

/** Цвета берега на рассвете: трава острова — зелень пака (камень обрыва — `shore.ts`), подложка воды — вода рассвета. */
const DAWN_SHORE = { headland: "#5f7a4a", sea: hex(ATMOS.dawn.water) }

/** Обратный пролёт на «Ещё ночь», мс: от текущего кадра пейзажа (первый ключ) над гаванью вверх к фонарю
 *  маяка — к концу камера у окна фонарной комнаты (дальше `TOWER.hideWithin` в `shore.ts`, башня видна). */
const BACK = {
  duration: 3000,
  keys: [
    { at: [-3, 10, -32], look: [LAMP.x, LAMP.y - 1, LAMP.z], fov: 46 }, // над гаванью, маяк впереди
    { at: [-1.2, LAMP.y + 0.6, -7], look: [LAMP.x, LAMP.y + 0.3, LAMP.z], fov: 40 }, // у фонаря
  ] as Key[],
}

/** Вспышка огня на конце обратного пролёта (мс от его начала): кадр заливает тёплым светом лампы (`rise`),
 *  под полным светом — новая ночь и план `CAMERA`, потом свет гаснет за `fall` мс. Цвет — как у входа во
 *  вступлении. */
const FLASH = { rise: [2150, 2900], swap: 3000, fall: 550, color: "ffe4af" }

/** Ход по времени: мягкий разгон, долгое торможение у пейзажа. */
const ease = (k: number): number => (k < 0.25 ? (k * k) / 0.5 : 1 - (Math.pow(1 - k, 2) * 0.75) / 0.5625)

/** Ореол солнца: радиальный градиент, тёплое ядро гаснет к краю. */
const sunGlow = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 214
      px[k + 2] = 160
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2.2) * 0.8)
    }
  return Texture.fromPixels(N, N, px)
}

/** Пролёт рассвета и пейзаж с маяком. Подключает `src/boot.ts` после `Intro`. */
export class Finale extends System<"finale"> {
  private tl: Animation | null = null
  private drift: Animation | null = null
  private shore!: Shore
  private sun!: Mesh
  private glow!: Mesh
  /** Солнце сейчас с тенями (рассвет). */
  private shadows = false
  /** Где сейчас камера пролёта: путь и доля — с этого кадра начинается обратный пролёт. */
  private at: { path: readonly Key[]; k: number } = { path: PATH, k: 1 }
  /** Обратный пролёт и гаснущая вспышка. */
  private back: Animation | null = null
  private fade: Animation | null = null
  /** Свет вспышки: квад прямо перед камерой, поверх всего. */
  private flash!: Mesh
  private flashQ = -1

  protected onAttach(): void {
    this.shore = shore(this.scene)
    this.sun = Mesh.sphere({
      name: "finale-sun",
      radius: 1,
      scale: SUN.size,
      position: SUN.at,
      material: Material.unlit({ color: SUN.disc }),
      castShadows: false,
    })
    this.glow = Mesh.plane({
      name: "finale-sun-glow",
      normal: [0, 0, 1],
      material: Material.unlit({ color: "#ffffff", map: sunGlow(), transparent: true }),
      castShadows: false,
    })
    // ореол чуть ближе диска, лицом к камере пейзажа
    const end = PATH[PATH.length - 1].at
    const d = Math.hypot(SUN.at[0] - end[0], SUN.at[1] - end[1], SUN.at[2] - end[2])
    const back = (d - 40) / d
    this.glow.position = [0, 1, 2].map((i) => end[i] + (SUN.at[i] - end[i]) * back) as V3
    this.glow.lookAt(end, "z")
    this.glow.scale = [SUN.glow, SUN.glow, 1]
    this.flash = Mesh.plane({
      name: "finale-flash",
      scale: 4,
      material: Material.unlit({ color: "#00000000", transparent: true, depthTest: false, depthWrite: false, doubleSided: true }),
      castShadows: false,
      receiveShadows: false,
    })
    this.flash.visible = false
    this.scene.add(this.sun, this.glow, this.flash)
    this.showSun(false)
    bus.on("dawn", () => this.start())
    bus.on("again", () => this.home())
    bus.on("night", () => this.stop())
  }

  /** Солнце с тенями на рассвет / луна без теней на ночь. Динамическое разрешение на рассвете выключено:
   *  под нагрузкой движок, ужимая буферы, перестаёт рисовать тени (проверено на desktop) — а пролёт лёгкий. */
  private light(dawn: boolean): void {
    if (dawn === this.shadows) return
    this.shadows = dawn
    relight(this.scene, dawn ? SUNLIGHT : null)
    this.scene.setRenderOptions(RENDER.scale, !dawn && RENDER.dynamic)
  }

  private showSun(v: boolean): void {
    this.sun.visible = v
    this.glow.visible = v
  }

  private start(): void {
    this.cancel()
    this.light(true)
    this.shore.paint(DAWN_SHORE.headland, DAWN_SHORE.sea, true)
    this.shore.show(true)
    this.showSun(true)
    this.pose(0)
    this.tl = Timeline({ clock: "game" })
      .animate({ from: 0, to: 1, duration: DURATION, easing: "linear", onUpdate: (k: number) => this.pose(ease(k)) })
      .call(DURATION, () => this.land())
      .play()
    evt("finale", "fly", "ms=" + DURATION)
  }

  private pose(k: number): void {
    if (phase.value !== "dawn") return
    this.at = { path: PATH, k }
    this.shore.follow(fly(this.scene.camera, PATH, k))
    const sun = Light.lastSun
    if (sun) {
      const t = Math.min(1, k / SUNLIGHT.turn)
      const s = t * t * (3 - 2 * t)
      sun.direction = [0, 1, 2].map((i) => MOON_DIR[i] + (SUNLIGHT.dir[i] - MOON_DIR[i]) * s) as V3
    }
  }

  /** Сели на пейзаж: итог проявляет журнал, камера дальше едва плывёт. */
  private land(): void {
    if (phase.value !== "dawn") return
    evt("finale", "land")
    bus.emit("landscape")
    const path = [PATH[PATH.length - 1], DRIFT]
    this.drift = Timeline({ clock: "game" })
      .animate({ from: 0, to: 1, duration: DRIFT_MS, easing: "linear", onUpdate: (k: number) => {
        if (phase.value !== "dawn") return
        this.at = { path, k: k * k * (3 - 2 * k) }
        fly(this.scene.camera, path, this.at.k)
      } })
      .play()
  }

  private cancel(): void {
    this.tl?.cancel()
    this.drift?.cancel()
    this.back?.cancel()
    this.tl = this.drift = this.back = null
  }

  /** «Ещё ночь»: с текущего кадра — к фонарю маяка, под вспышкой — новая ночь. */
  private home(): void {
    const { path, k } = this.at
    const s = Math.max(0, Math.min(1, k)) * (path.length - 1)
    const i = Math.min(path.length - 2, Math.floor(s))
    const from: Key = {
      at: along((j) => path[j].at, path.length, k),
      look: along((j) => path[j].look, path.length, k),
      fov: path[i].fov + (path[i + 1].fov - path[i].fov) * (s - i),
    }
    const keys = [from, ...BACK.keys]
    this.cancel()
    this.fade?.cancel()
    evt("finale", "back", "ms=" + BACK.duration)
    // плавный разгон и торможение у фонаря
    const go = (t: number): number => t * t * (3 - 2 * t)
    this.back = Timeline({ clock: "game" })
      .animate({ from: 0, to: 1, duration: BACK.duration, easing: "linear", onUpdate: (t: number) => {
        if (phase.value !== "dawn") return
        this.shore.follow(fly(this.scene.camera, keys, go(t)))
        const ms = t * BACK.duration
        this.glare(Math.max(0, Math.min(1, (ms - FLASH.rise[0]) / (FLASH.rise[1] - FLASH.rise[0]))))
      } })
      .call(FLASH.swap, () => this.enter())
      .play()
  }

  /** Под полным светом: новая ночь (камера на план — `stop`), свет гаснет. */
  private enter(): void {
    if (phase.value !== "dawn") return
    startNight()
    evt("finale", "enter")
    this.glare(1)
    this.fade = Timeline({ clock: "game" })
      .animate({ from: 1, to: 0, duration: FLASH.fall, easing: "linear", onUpdate: (a: number) => this.glare(a * a) })
      .call(FLASH.fall, () => this.glare(0))
      .play()
  }

  /** Свет вспышки силой `a` 0…1 — квад в 0,3 м перед камерой; цвет перекрашиваем, только когда альфа сменилась. */
  private glare(a: number): void {
    const q = Math.round(Math.max(0, Math.min(1, a)) * 255)
    const on = q > 0
    if (this.flash.visible !== on) this.flash.visible = on
    if (!on) return
    const cam = this.scene.camera
    const p = cam.position
    const f = cam.forward
    this.flash.position = [p.x + f.x * 0.3, p.y + f.y * 0.3, p.z + f.z * 0.3]
    this.flash.lookAt([p.x, p.y, p.z], "z")
    if (q !== this.flashQ) {
      this.flashQ = q
      this.flash.material.color = "#" + FLASH.color + q.toString(16).padStart(2, "0")
    }
  }

  /** Новая ночь: камера на план, берег и солнце убраны. */
  private stop(): void {
    if (!this.tl && !this.drift && !this.back && !this.sun.visible) return
    this.cancel()
    this.light(false)
    this.shore.show(false)
    this.showSun(false)
    evt("finale", "off")
    const cam = this.scene.camera
    cam.position = CAMERA.at
    cam.lookAt(CAMERA.lookAt)
    setFov(cam, CAMERA.fov)
  }

  update(): void {}
}
